import { NextRequest, NextResponse } from 'next/server';
import {
  createQuizAdminClient,
  sendQuizRequestBroadcast,
  validateQuizCreatePayload,
} from '@/lib/server/quizRequestsHelper';

const supabaseAdmin = createQuizAdminClient();

/** 선생님 로그인 세션(Bearer JWT) 검증 및 소속 학원·활성 상태 확인 */
async function authenticateActiveTeacher(req: NextRequest) {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { ok: false as const, status: 401, error: '인증 토큰이 누락되었습니다.' };
  }

  const token = authHeader.substring(7).trim();
  const { data: { user }, error: authErr } = await supabaseAdmin.auth.getUser(token);
  if (authErr || !user) {
    return { ok: false as const, status: 401, error: '유효하지 않거나 만료된 로그인 세션입니다.' };
  }

  const { data: teacher, error: tErr } = await supabaseAdmin
    .from('ams_teachers')
    .select('id, academy_id, role, is_deleted')
    .eq('user_id', user.id)
    .maybeSingle();

  if (tErr || !teacher || teacher.is_deleted || !teacher.academy_id) {
    return { ok: false as const, status: 403, error: '활성 교사 계정을 확인할 수 없습니다.' };
  }

  return { ok: true as const, teacher };
}

/**
 * POST /api/quiz-requests
 * 선생님이 [Quiz 만들기] 버튼 클릭 시 호출:
 * 1) 선생님 로그인 세션 인증
 * 2) 호크마노트 모듈 활성 여부 확인
 * 3) 입력값(bookcode, start_page<=end_page, problem_count 1~30) 및 학생 학원 일치 검증
 * 4) ams_quiz_requests INSERT 후 Private Broadcast 채널로 { request_id } 신호 발송
 */
export async function POST(req: NextRequest) {
  try {
    const auth = await authenticateActiveTeacher(req);
    if (!auth.ok) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const academyId = auth.teacher.academy_id;

    // 호크마노트 모듈 활성 여부 검증
    const { data: mod, error: modErr } = await supabaseAdmin
      .from('academy_modules')
      .select('status')
      .eq('academy_id', academyId)
      .eq('module_code', 'hokmanote')
      .maybeSingle();

    if (modErr || !mod || ['inactive', 'suspended'].includes(mod.status)) {
      return NextResponse.json(
        { success: false, error_code: 'MODULE_INACTIVE', error: '오답노트 모듈이 활성화되어 있지 않습니다.' },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ success: false, error: '요청 본문이 올바르지 않습니다.' }, { status: 400 });
    }

    const validated = validateQuizCreatePayload(body as Record<string, unknown>);
    if (!validated.ok) {
      return NextResponse.json({ success: false, error: validated.error }, { status: 400 });
    }

    const input = validated.data;
    let resolvedStudentName = input.studentName;

    // student_id가 전달된 경우 선생님과 같은 학원 소속인지 검증
    if (input.studentId) {
      const { data: student, error: sErr } = await supabaseAdmin
        .from('ams_students')
        .select('id, academy_id, name, is_deleted')
        .eq('id', input.studentId)
        .maybeSingle();

      if (sErr || !student || student.is_deleted) {
        return NextResponse.json({ success: false, error: '유효한 학생 정보를 찾을 수 없습니다.' }, { status: 404 });
      }
      if (student.academy_id !== academyId) {
        return NextResponse.json(
          { success: false, error_code: 'ACADEMY_MISMATCH', error: '다른 학원 소속 학생에 대한 요청은 생성할 수 없습니다.' },
          { status: 403 }
        );
      }
      if (!resolvedStudentName && student.name) {
        resolvedStudentName = student.name;
      }
    }

    const { data: created, error: insErr } = await supabaseAdmin
      .from('ams_quiz_requests')
      .insert([
        {
          academy_id: academyId,
          student_id: input.studentId,
          student_name: resolvedStudentName,
          requested_by_teacher_id: auth.teacher.id,
          bookcode: input.bookcode,
          book_name: input.bookName,
          start_page: input.startPage,
          end_page: input.endPage,
          problem_count: input.problemCount,
          status: 'pending',
        },
      ])
      .select('id, academy_id, student_id, student_name, bookcode, book_name, start_page, end_page, problem_count, status, created_at')
      .single();

    if (insErr || !created) {
      console.error('[quiz-requests] Insert error:', insErr?.code || 'unknown');
      return NextResponse.json(
        { success: false, error: '퀴즈 생성 요청 저장 중 오류가 발생했습니다.' },
        { status: 500 }
      );
    }

    // 요청 생성 직후 서버(service_role)에서 Private Broadcast 채널로 request_id만 발송
    const broadcast = await sendQuizRequestBroadcast(academyId, created.id);

    return NextResponse.json(
      {
        success: true,
        request: created,
        broadcast_sent: broadcast.sent,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error('[quiz-requests] POST Fatal Exception:', err instanceof Error ? err.message : 'unknown');
    return NextResponse.json({ success: false, error: '서버 내부 오류가 발생했습니다.' }, { status: 500 });
  }
}
