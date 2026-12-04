import { NextRequest, NextResponse } from 'next/server';
import { verifyHostRequest } from '@/lib/server/hostAuth';
import { createQuizAdminClient, UUID_REGEX } from '@/lib/server/quizRequestsHelper';

const supabaseAdmin = createQuizAdminClient();

/**
 * PATCH /api/app/v1/quiz-requests/:id/complete
 * 처리 완료된 퀴즈 요청을 completed 상태로 기록한다.
 */
export async function PATCH(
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

    const { data: existing } = await supabaseAdmin
      .from('ams_quiz_requests')
      .select('id, status, claimed_by_device_id, completed_at')
      .eq('id', id)
      .eq('academy_id', auth.academyId)
      .maybeSingle();

    if (!existing) {
      return NextResponse.json(
        { success: false, error_code: 'NOT_FOUND', error: '해당 퀴즈 요청을 찾을 수 없습니다.' },
        { status: 404 }
      );
    }

    if (existing.status === 'completed') {
      return NextResponse.json({ success: true, idempotent: true, request: existing });
    }

    if (existing.status !== 'processing') {
      return NextResponse.json(
        {
          success: false,
          error_code: 'INVALID_STATE_TRANSITION',
          error: `processing 상태에서만 완료 처리할 수 있습니다. (현재 상태: ${existing.status})`,
        },
        { status: 409 }
      );
    }

    const { data: updated, error: updErr } = await supabaseAdmin
      .from('ams_quiz_requests')
      .update({
        status: 'completed',
        completed_at: new Date().toISOString(),
        error_message: null,
      })
      .eq('id', id)
      .eq('academy_id', auth.academyId)
      .eq('status', 'processing')
      .select('id, status, claimed_at, completed_at')
      .maybeSingle();

    if (updErr || !updated) {
      console.error('[v1/quiz-requests/complete] Update error:', updErr?.code || 'unknown');
      return NextResponse.json({ success: false, error: '완료 처리 중 오류가 발생했습니다.' }, { status: 500 });
    }

    return NextResponse.json({ success: true, idempotent: false, request: updated });
  } catch (err) {
    console.error('[v1/quiz-requests/complete] Fatal:', err instanceof Error ? err.message : 'unknown');
    return NextResponse.json({ success: false, error: '서버 내부 오류가 발생했습니다.' }, { status: 500 });
  }
}
