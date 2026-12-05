import { NextRequest, NextResponse } from 'next/server';
import { verifyHostRequest } from '@/lib/server/hostAuth';
import {
  createQuizAdminClient,
  QUIZ_REQUEST_STATUSES,
  QuizRequestStatus,
  reconcileStaleQuizRequests,
} from '@/lib/server/quizRequestsHelper';

const supabaseAdmin = createQuizAdminClient();

/**
 * GET /api/app/v1/quiz-requests?status=pending
 * 호크마노트 기기 토큰으로 우리 학원의 퀴즈 생성 요청 목록을 조회한다.
 * 조회 직전 5분 초과 processing -> pending 복구, 2시간 초과 pending -> expired 정리를 함께 수행한다.
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await verifyHostRequest(req, supabaseAdmin);
    if (!auth.ok) {
      return NextResponse.json(
        { success: false, error_code: auth.errorCode, error: auth.error },
        { status: auth.status }
      );
    }

    const rawStatus = (req.nextUrl.searchParams.get('status') || 'pending').trim();
    if (!QUIZ_REQUEST_STATUSES.includes(rawStatus as QuizRequestStatus)) {
      return NextResponse.json(
        { success: false, error_code: 'INVALID_STATUS', error: '유효하지 않은 status 값입니다.' },
        { status: 400 }
      );
    }

    // 조회 시 오래된 processing/pending 자동 정리
    await reconcileStaleQuizRequests(supabaseAdmin, auth.academyId);

    const { data, error } = await supabaseAdmin
      .from('ams_quiz_requests')
      .select('id, academy_id, student_id, student_name, bookcode, book_name, start_page, end_page, problem_count, filters_json, status, error_message, claimed_by_device_id, claimed_at, completed_at, created_at')
      .eq('academy_id', auth.academyId)
      .eq('status', rawStatus)
      .order('created_at', { ascending: true })
      .limit(100);

    if (error) {
      console.error('[v1/quiz-requests] GET error:', error.code || 'unknown');
      return NextResponse.json(
        { success: false, error: '퀴즈 요청 목록 조회 중 오류가 발생했습니다.' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      count: (data || []).length,
      requests: data || [],
    });
  } catch (err) {
    console.error('[v1/quiz-requests] GET Fatal:', err instanceof Error ? err.message : 'unknown');
    return NextResponse.json({ success: false, error: '서버 내부 오류가 발생했습니다.' }, { status: 500 });
  }
}
