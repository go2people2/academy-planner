import crypto from 'crypto';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const BOOKCODE_REGEX = /^[a-zA-Z0-9._-]{2,100}$/;

export const QUIZ_REQUEST_STATUSES = [
  'pending',
  'processing',
  'completed',
  'failed',
  'expired',
] as const;

export type QuizRequestStatus = (typeof QUIZ_REQUEST_STATUSES)[number];

export const QUIZ_BROADCAST_EVENT = 'new_quiz_request';
export const PROCESSING_TIMEOUT_MS = 5 * 60 * 1000; // 5분
export const PENDING_EXPIRE_MS = 2 * 60 * 60 * 1000; // 2시간
export const REALTIME_JWT_TTL_SECONDS = 15 * 60; // 15분 단기 JWT

export function createQuizAdminClient(): SupabaseClient {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL || '',
    process.env.SUPABASE_SERVICE_ROLE_KEY || '',
    {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    }
  );
}

export function getQuizBroadcastChannel(academyId: string): string {
  return `quiz-requests:${academyId}`;
}

/**
 * 조회 및 선점 직전에 해당 학원의 오래된 요청을 정리한다.
 * 1) processing 5분 초과 -> pending 복구 (claimed_at, claimed_by_device_id 초기화)
 * 2) pending 2시간 초과 -> expired 만료 처리
 */
export async function reconcileStaleQuizRequests(
  supabaseAdmin: SupabaseClient,
  academyId: string
): Promise<void> {
  const processingCutoff = new Date(Date.now() - PROCESSING_TIMEOUT_MS).toISOString();
  const pendingCutoff = new Date(Date.now() - PENDING_EXPIRE_MS).toISOString();

  await supabaseAdmin
    .from('ams_quiz_requests')
    .update({
      status: 'pending',
      claimed_at: null,
      claimed_by_device_id: null,
    })
    .eq('academy_id', academyId)
    .eq('status', 'processing')
    .lt('claimed_at', processingCutoff);

  await supabaseAdmin
    .from('ams_quiz_requests')
    .update({ status: 'expired' })
    .eq('academy_id', academyId)
    .eq('status', 'pending')
    .lt('created_at', pendingCutoff);
}

/**
 * 서버(service_role)에서 Supabase Realtime Private Broadcast 채널로
 * 새 퀴즈 요청 알림을 발송한다.
 * - payload에는 오직 { request_id }만 담아 개인정보 유출을 방지한다.
 */
export async function sendQuizRequestBroadcast(
  academyId: string,
  requestId: string
): Promise<{ sent: boolean; status?: number }> {
  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/+$/, '');
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!supabaseUrl || !serviceKey) {
    return { sent: false };
  }

  try {
    const res = await fetch(`${supabaseUrl}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
      body: JSON.stringify({
        messages: [
          {
            topic: getQuizBroadcastChannel(academyId),
            event: QUIZ_BROADCAST_EVENT,
            payload: { request_id: requestId },
            private: true,
          },
        ],
      }),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      console.error('[quiz-requests] Broadcast HTTP error:', res.status, errBody.slice(0, 200));
    }

    return { sent: res.ok, status: res.status };
  } catch (err) {
    console.error('[quiz-requests] Broadcast dispatch failed:', err instanceof Error ? err.message : 'unknown');
    return { sent: false };
  }
}

/**
 * 호크마노트가 자기 학원의 Private Broadcast 채널만 구독할 수 있도록
 * SUPABASE_JWT_SECRET으로 15분 단기 HS256 JWT를 서명해 발급한다.
 *
 * ⚠️ [주의] Supabase 프로젝트에서 legacy HS256 shared secret이 revoke되면
 * 이 함수가 발급하는 토큰은 Realtime에서 거부됩니다.
 * ES256(ECC P-256) 전환 절차는 docs/QUIZ_REALTIME_JWT_NOTES.md를 참고하세요.
 */
export function mintRealtimeBroadcastJwt(
  academyId: string,
  deviceId: string
): { token: string; expiresAt: string } | null {
  const jwtSecret = process.env.SUPABASE_JWT_SECRET?.trim();
  if (!jwtSecret) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  const expSec = nowSec + REALTIME_JWT_TTL_SECONDS;

  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      role: 'authenticated',
      aud: 'authenticated',
      sub: deviceId,
      academy_id: academyId,
      device_id: deviceId,
      iat: nowSec,
      exp: expSec,
    })
  ).toString('base64url');

  const signature = crypto
    .createHmac('sha256', jwtSecret)
    .update(`${header}.${payload}`)
    .digest('base64url');

  return {
    token: `${header}.${payload}.${signature}`,
    expiresAt: new Date(expSec * 1000).toISOString(),
  };
}

import { QuizFiltersJson } from '@/lib/quizCatalogFilter';

/** 선생님 요청 생성 payload 유효성 검증 */
export interface ValidatedQuizCreateInput {
  studentId: string | null;
  studentName: string | null;
  bookcode: string;
  bookName: string | null;
  startPage: number;
  endPage: number;
  problemCount: number;
  filtersJson: QuizFiltersJson | null;
}

function validateFiltersJson(
  raw: unknown,
  startPage: number,
  endPage: number
): { ok: true; value: QuizFiltersJson | null } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, value: null };
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'filters_json 형식이 올바르지 않습니다.' };
  }

  const obj = raw as Record<string, unknown>;
  const normalized: QuizFiltersJson = {};

  if (obj.section_names !== undefined && obj.section_names !== null) {
    if (!Array.isArray(obj.section_names)) {
      return { ok: false, error: 'section_names는 문자열 배열이어야 합니다.' };
    }
    const clean = obj.section_names
      .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      .map((s) => s.trim());
    if (clean.length > 0) normalized.section_names = Array.from(new Set(clean));
  }

  if (obj.excluded_ranges !== undefined && obj.excluded_ranges !== null) {
    if (!Array.isArray(obj.excluded_ranges)) {
      return { ok: false, error: 'excluded_ranges는 배열이어야 합니다.' };
    }
    const cleanRanges = [];
    for (const r of obj.excluded_ranges) {
      if (!r || typeof r !== 'object') continue;
      const rs = Number((r as Record<string, unknown>).start_page);
      const re = Number((r as Record<string, unknown>).end_page);
      if (!Number.isInteger(rs) || !Number.isInteger(re) || rs < 1 || re < rs || rs > endPage || re < startPage) {
        return { ok: false, error: '제외 페이지 범위가 올바르지 않습니다.' };
      }
      cleanRanges.push({ start_page: rs, end_page: re });
    }
    if (cleanRanges.length > 0) normalized.excluded_ranges = cleanRanges;
  }

  if (!normalized.section_names && !normalized.excluded_ranges) {
    return { ok: true, value: null };
  }
  return { ok: true, value: normalized };
}

export function validateQuizCreatePayload(
  body: Record<string, unknown>
): { ok: true; data: ValidatedQuizCreateInput } | { ok: false; error: string } {
  const rawBookcode = typeof body.bookcode === 'string' ? body.bookcode.trim() : '';
  if (!BOOKCODE_REGEX.test(rawBookcode)) {
    return { ok: false, error: '유효한 교재 코드(bookcode) 형식이 아닙니다.' };
  }

  const startPage = Number(body.start_page);
  const endPage = Number(body.end_page);
  if (!Number.isInteger(startPage) || !Number.isInteger(endPage) || startPage < 1 || startPage > endPage) {
    return { ok: false, error: '페이지 범위(start_page <= end_page, 1 이상 정수)가 올바르지 않습니다.' };
  }

  const problemCount = body.problem_count === undefined || body.problem_count === null
    ? 8
    : Number(body.problem_count);
  if (!Number.isInteger(problemCount) || problemCount < 1 || problemCount > 30) {
    return { ok: false, error: '문항 수(problem_count)는 1~30 사이의 정수여야 합니다.' };
  }

  const rawStudentId = typeof body.student_id === 'string' ? body.student_id.trim() : '';
  if (rawStudentId && !UUID_REGEX.test(rawStudentId)) {
    return { ok: false, error: '유효한 학생 ID(UUID) 형식이 아닙니다.' };
  }

  const studentName = typeof body.student_name === 'string' ? body.student_name.trim() || null : null;
  const bookName = typeof body.book_name === 'string' ? body.book_name.trim() || null : null;

  const validatedFilters = validateFiltersJson(body.filters_json, startPage, endPage);
  if (!validatedFilters.ok) {
    return { ok: false, error: validatedFilters.error };
  }

  return {
    ok: true,
    data: {
      studentId: rawStudentId || null,
      studentName,
      bookcode: rawBookcode,
      bookName,
      startPage,
      endPage,
      problemCount,
      filtersJson: validatedFilters.value,
    },
  };
}
