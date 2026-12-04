import { NextRequest, NextResponse } from 'next/server';
import { verifyHostRequest } from '@/lib/server/hostAuth';
import { createQuizAdminClient, UUID_REGEX } from '@/lib/server/quizRequestsHelper';

const supabaseAdmin = createQuizAdminClient();

/**
 * PATCH /api/app/v1/quiz-requests/:id/fail
 * 처리 실패한 퀴즈 요청을 failed 상태와 error_message로 기록한다.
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

    const body = await req.json().catch(() => ({}));
    const rawMsg = typeof body?.error_message === 'string' ? body.error_message.trim() : '';
    const safeErrorMessage = rawMsg ? rawMsg.slice(0, 1000) : '처리 중 오류가 발생했습니다.';

    const { data: existing } = await supabaseAdmin
      .from('ams_quiz_requests')
      .select('id, status')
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
      return NextResponse.json(
        { success: false, error_code: 'ALREADY_COMPLETED', error: '이미 완료된 요청은 실패 처리할 수 없습니다.' },
        { status: 409 }
      );
    }

    const { data: updated, error: updErr } = await supabaseAdmin
      .from('ams_quiz_requests')
      .update({
        status: 'failed',
        error_message: safeErrorMessage,
      })
      .eq('id', id)
      .eq('academy_id', auth.academyId)
      .select('id, status, error_message, claimed_at')
      .maybeSingle();

    if (updErr || !updated) {
      console.error('[v1/quiz-requests/fail] Update error:', updErr?.code || 'unknown');
      return NextResponse.json({ success: false, error: '실패 상태 기록 중 오류가 발생했습니다.' }, { status: 500 });
    }

    return NextResponse.json({ success: true, request: updated });
  } catch (err) {
    console.error('[v1/quiz-requests/fail] Fatal:', err instanceof Error ? err.message : 'unknown');
    return NextResponse.json({ success: false, error: '서버 내부 오류가 발생했습니다.' }, { status: 500 });
  }
}
