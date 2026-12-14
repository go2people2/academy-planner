'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { QUIZ_POLL_INTERVAL_MS, QUIZ_POLL_TIMEOUT_MS } from '@/lib/quizConstants';
import { QuizFiltersJson } from '@/lib/quizCatalogFilter';

export type QuizRequestUiStatus =
  | 'idle'
  | 'submitting'
  | 'pending'
  | 'processing'
  | 'completed'
  | 'failed'
  | 'expired'
  | 'timeout'
  | 'error';

export interface QuizSubmitPayload {
  student_id: string;
  student_name: string;
  bookcode: string;
  start_page: number;
  end_page: number;
  problem_count: number;
  filters_json?: QuizFiltersJson | null;
}

export interface QuizRequestItemStatus {
  key: string;
  label: string;
  status: QuizRequestUiStatus;
  message: string;
}

export interface QuizSubmitTodayTestMeta {
  bookcode: string;
  bookName: string;
  startPage: number;
  endPage: number;
  problemCount: number;
  sectionNames?: string[];
  chapterNames?: string[];
}

export interface QuizRequestState {
  status: QuizRequestUiStatus;
  message: string | null;
  requestId: string | null;
  isBusy: boolean;
  itemStatuses: Record<string, QuizRequestItemStatus>;
  submitQuizRequest: (
    payload: QuizSubmitPayload,
    meta?: {
      itemKey?: string;
      itemLabel?: string;
      onCompleted?: () => Promise<void> | void;
      todayTestMeta?: QuizSubmitTodayTestMeta;
    }
  ) => Promise<void>;
  resetStatus: () => void;
}

export const TIMEOUT_MESSAGE =
  '호크마노트가 응답하지 않습니다. 호크마노트가 켜져 있는지 확인해 주세요.';

/** 서버/호크마노트 실패 메시지를 선생님용 한글 안내로 정리 */
export function formatQuizFailureMessage(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '퀴즈 생성에 실패했습니다.';
  if (/[가-힣]/.test(trimmed)) return trimmed;

  const lower = trimmed.toLowerCase();
  if (lower.includes('no problem') || lower.includes('no data') || lower.includes('empty')) {
    return '해당 페이지 범위에 등록된 문제 데이터가 없습니다.';
  }
  if (lower.includes('not found') || lower.includes('bookcode')) {
    return '오답노트에서 해당 교재 또는 페이지 데이터를 찾을 수 없습니다.';
  }
  if (lower.includes('timeout')) {
    return TIMEOUT_MESSAGE;
  }
  return `퀴즈 생성에 실패했습니다. (${trimmed})`;
}

/** 현재 로그인 선생님 ID 조회 (localStorage ams_user 기반) */
export function getCurrentTeacherId(): string {
  if (typeof window === 'undefined') return 'default';
  try {
    const raw = window.localStorage.getItem('ams_user');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.id) return String(parsed.id);
      if (parsed?.email) return String(parsed.email);
    }
  } catch {
    // 무시
  }
  return 'default';
}

export async function getAccessToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data?.session?.access_token ?? null;
}

export async function postQuizRequest(
  token: string,
  payload: QuizSubmitPayload
): Promise<{ id?: string; error?: string }> {
  const res = await fetch('/api/quiz-requests', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return { error: data?.error || '퀴즈 요청에 실패했습니다.' };
  }
  const id = data?.request?.id as string | undefined;
  return id ? { id } : { error: '요청 ID를 확인할 수 없습니다.' };
}

export function useQuizRequest(): QuizRequestState {
  const [status, setStatus] = useState<QuizRequestUiStatus>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [itemStatuses, setItemStatuses] = useState<Record<string, QuizRequestItemStatus>>({});
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const mountedRef = useRef(true);
  const completedIdsRef = useRef<Set<string>>(new Set());

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopPolling();
    };
  }, [stopPolling]);

  const updateBoth = useCallback(
    (itemKey: string, itemLabel: string, nextStatus: QuizRequestUiStatus, nextMsg: string) => {
      setStatus(nextStatus);
      setMessage(nextMsg);
      setItemStatuses((prev) => ({
        ...prev,
        [itemKey]: { key: itemKey, label: itemLabel, status: nextStatus, message: nextMsg },
      }));
    },
    []
  );

  const pollStatus = useCallback(
    async (
      id: string,
      token: string,
      startedAt: number,
      itemKey: string,
      itemLabel: string,
      onCompleted?: () => Promise<void> | void
    ) => {
      if (!mountedRef.current) return;
      if (Date.now() - startedAt >= QUIZ_POLL_TIMEOUT_MS) {
        stopPolling();
        updateBoth(itemKey, itemLabel, 'timeout', TIMEOUT_MESSAGE);
        return;
      }

      try {
        const res = await fetch(`/api/quiz-requests?id=${encodeURIComponent(id)}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok || !mountedRef.current) return;
        const data = await res.json();
        const nextStatus = data?.request?.status as string | undefined;

        if (nextStatus === 'completed') {
          stopPolling();
          updateBoth(itemKey, itemLabel, 'completed', '호크마노트에서 인쇄 중');
          if (onCompleted && !completedIdsRef.current.has(id)) {
            completedIdsRef.current.add(id);
            try {
              await onCompleted();
            } catch (err) {
              console.error('[useQuizRequest] onCompleted error:', err);
            }
          }
        } else if (nextStatus === 'failed') {
          stopPolling();
          updateBoth(
            itemKey,
            itemLabel,
            'failed',
            formatQuizFailureMessage(data?.request?.error_message)
          );
        } else if (nextStatus === 'expired') {
          stopPolling();
          updateBoth(itemKey, itemLabel, 'expired', TIMEOUT_MESSAGE);
        } else if (nextStatus === 'processing') {
          updateBoth(itemKey, itemLabel, 'processing', '호크마노트에서 퀴즈 PDF 생성 중...');
        }
      } catch {
        // 일시적 네트워크 오류 시 다음 폴링에서 재시도
      }
    },
    [stopPolling, updateBoth]
  );

  const submitQuizRequest = useCallback(
    async (
      payload: QuizSubmitPayload,
      meta?: {
        itemKey?: string;
        itemLabel?: string;
        onCompleted?: () => Promise<void> | void;
        todayTestMeta?: QuizSubmitTodayTestMeta;
      }
    ) => {
      const itemKey = meta?.itemKey || `${payload.bookcode}-${payload.start_page}-${payload.end_page}`;
      const itemLabel =
        meta?.itemLabel || `${payload.bookcode} p.${payload.start_page}~${payload.end_page}`;

      stopPolling();
      setRequestId(null);
      updateBoth(itemKey, itemLabel, 'submitting', '요청 전송 중...');

      try {
        const token = await getAccessToken();
        if (!token) {
          updateBoth(
            itemKey,
            itemLabel,
            'error',
            '로그인 세션이 만료되었습니다. 새로고침 후 다시 시도해 주세요.'
          );
          return;
        }

        const result = await postQuizRequest(token, payload);
        if (result.error || !result.id) {
          updateBoth(itemKey, itemLabel, 'error', result.error || '퀴즈 요청에 실패했습니다.');
          return;
        }

        const createdId = result.id;
        setRequestId(createdId);
        updateBoth(itemKey, itemLabel, 'pending', '호크마노트 응답 대기 중...');

        const startedAt = Date.now();
        pollTimerRef.current = setInterval(() => {
          void pollStatus(createdId, token, startedAt, itemKey, itemLabel, meta?.onCompleted);
        }, QUIZ_POLL_INTERVAL_MS);
      } catch {
        updateBoth(
          itemKey,
          itemLabel,
          'error',
          '네트워크 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.'
        );
      }
    },
    [pollStatus, stopPolling, updateBoth]
  );

  const resetStatus = useCallback(() => {
    stopPolling();
    setStatus('idle');
    setMessage(null);
    setRequestId(null);
  }, [stopPolling]);

  const isBusy = status === 'submitting' || status === 'pending' || status === 'processing';

  return { status, message, requestId, isBusy, itemStatuses, submitQuizRequest, resetStatus };
}
