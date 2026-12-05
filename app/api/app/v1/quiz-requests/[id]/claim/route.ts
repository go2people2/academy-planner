import { NextRequest, NextResponse } from 'next/server';
import { verifyHostRequest } from '@/lib/server/hostAuth';
import {
  createQuizAdminClient,
  reconcileStaleQuizRequests,
  UUID_REGEX,
} from '@/lib/server/quizRequestsHelper';

const supabaseAdmin = createQuizAdminClient();

/**
 * POST /api/app/v1/quiz-requests/:id/claim
 * 원자적 조건부 UPDATE로 pending 요청을 선점한다.
 * - 선점 성공: 200 (idempotent: false)
 * - 같은 기기가 이미 processing 상태로 선점한 재호출: 200 (idempotent: true)
 * - 다른 기기가 선점 중이거나 완료/실패/만료 상태: 409 Conflict
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await verifyHostRequest(req, supabaseAdmin);
    if (!auth.ok) {
      return NextResponse.json(
        { success: false, error_code: auth.errorCode, error: auth.error },
        { status: auth.status }
      );
    }

    const { id } = await context.params;
    if (!id || !UUID_REGEX.test(id)) {
      return NextResponse.json(
        { success: false, error_code: 'INVALID_ID', error: '유효한 요청 ID(UUID)가 필요합니다.' },
        { status: 400 }
      );
    }

    // 선점 직전 5분 초과 processing 복구 및 2시간 초과 pending 만료 정리
    await reconcileStaleQuizRequests(supabaseAdmin, auth.academyId);

    const nowIso = new Date().toISOString();
    const { data: claimed, error: updErr } = await supabaseAdmin
      .from('ams_quiz_requests')
      .update({
        status: 'processing',
        claimed_at: nowIso,
        claimed_by_device_id: auth.deviceId,
      })
      .eq('id', id)
      .eq('academy_id', auth.academyId)
      .eq('status', 'pending')
      .select('id, academy_id, student_id, student_name, bookcode, book_name, start_page, end_page, problem_count, filters_json, status, claimed_by_device_id, claimed_at, created_at')
      .maybeSingle();

    if (updErr) {
      console.error('[v1/quiz-requests/claim] Update error:', updErr.code || 'unknown');
      return NextResponse.json({ success: false, error: '요청 선점 처리 중 오류가 발생했습니다.' }, { status: 500 });
    }

    if (claimed) {
      return NextResponse.json({ success: true, idempotent: false, request: claimed });
    }

    // 선점 실패 시 현재 상태 확인 (같은 기기 재호출 200 멱등 vs 404 vs 409)
    const { data: existing } = await supabaseAdmin
      .from('ams_quiz_requests')
      .select('id, academy_id, student_id, student_name, bookcode, book_name, start_page, end_page, problem_count, filters_json, status, claimed_by_device_id, claimed_at, completed_at, created_at')
      .eq('id', id)
      .eq('academy_id', auth.academyId)
      .maybeSingle();

    if (!existing) {
      return NextResponse.json(
        { success: false, error_code: 'NOT_FOUND', error: '해당 퀴즈 요청을 찾을 수 없습니다.' },
        { status: 404 }
      );
    }

    if (existing.status === 'processing' && existing.claimed_by_device_id === auth.deviceId) {
      return NextResponse.json({ success: true, idempotent: true, request: existing });
    }

    return NextResponse.json(
      {
        success: false,
        error_code: 'ALREADY_CLAIMED_OR_FINISHED',
        error: `이미 처리 중이거나 종료된 요청입니다. (현재 상태: ${existing.status})`,
        current_status: existing.status,
      },
      { status: 409 }
    );
  } catch (err) {
    console.error('[v1/quiz-requests/claim] Fatal:', err instanceof Error ? err.message : 'unknown');
    return NextResponse.json({ success: false, error: '서버 내부 오류가 발생했습니다.' }, { status: 500 });
  }
}
