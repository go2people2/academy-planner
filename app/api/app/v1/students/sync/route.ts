import { NextRequest, NextResponse } from 'next/server';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { verifyHostRequest } from '@/lib/server/hostAuth';
import {
  UUID_REGEX,
  StudentSyncPayload,
  SyncResult,
  SyncError,
  ExistingStudentRecord,
  validateTeacherAssignment,
  buildStudentUpdatePayload,
  buildStudentInsertPayload,
  prefetchTeacherMap,
  prefetchExistingStudents,
} from '@/lib/server/studentSyncHelper';

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL || '',
  process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  }
);

async function syncSingleStudent(
  supabase: SupabaseClient,
  item: StudentSyncPayload,
  academyId: string,
  teacherMap: Map<string, { id: string; is_deleted: boolean }>,
  existingStudentsMap: Map<string, ExistingStudentRecord>
): Promise<{ result?: SyncResult; error?: SyncError }> {
  const studentId = item.id;

  if (!studentId || !UUID_REGEX.test(studentId)) {
    return {
      error: {
        id: studentId || 'unknown',
        error_code: 'INVALID_ID',
        message: '유효한 UUID 형식의 학생 ID가 필요합니다.',
      },
    };
  }

  const teacherError = validateTeacherAssignment(studentId, item.teacher_id, teacherMap);
  if (teacherError) {
    return { error: teacherError };
  }

  const existing = existingStudentsMap.get(studentId);
  if (existing) {
    if (existing.academy_id !== academyId) {
      return {
        error: {
          id: studentId,
          error_code: 'ACADEMY_MISMATCH',
          message: '다른 학원에 등록된 학생 ID입니다.',
        },
      };
    }

    if (existing.is_deleted) {
      return {
        error: {
          id: studentId,
          error_code: 'STUDENT_DELETED',
          message: '퇴원/삭제 처리된 학생은 업로드로 수정하거나 복원할 수 없습니다.',
        },
      };
    }

    const { payload: updatePayload, error: updateBuildErr } = buildStudentUpdatePayload(item, existing);
    if (updateBuildErr) {
      return { error: updateBuildErr };
    }

    if (Object.keys(updatePayload).length > 0) {
      const { error: updErr } = await supabase
        .from('ams_students')
        .update(updatePayload)
        .eq('id', studentId)
        .eq('academy_id', academyId);

      if (updErr) {
        console.error(`[students/sync] Update error for ${studentId}:`, updErr);
        return {
          error: {
            id: studentId,
            error_code: 'UPDATE_FAILED',
            message: '학생 정보 갱신 중 데이터베이스 오류가 발생했습니다.',
          },
        };
      }
    }

    return { result: { id: studentId, status: 'updated' } };
  }

  const { payload: insertPayload, error: insertBuildErr } = buildStudentInsertPayload(item, academyId);
  if (insertBuildErr || !insertPayload) {
    return { error: insertBuildErr };
  }

  const { error: insErr } = await supabase.from('ams_students').insert([insertPayload]);
  if (insErr) {
    // 동시 요청 등으로 인한 중복 삽입 시도 재확인
    if (insErr.code === '23505') {
      const { data: recheck } = await supabase
        .from('ams_students')
        .select('id, academy_id')
        .eq('id', studentId)
        .maybeSingle();

      if (recheck && recheck.academy_id === academyId) {
        return { result: { id: studentId, status: 'updated' } };
      }
    }

    console.error(`[students/sync] Insert error for ${studentId}:`, insErr);
    return {
      error: {
        id: studentId,
        error_code: 'INSERT_FAILED',
        message: '신규 학생 등록 중 데이터베이스 오류가 발생했습니다.',
      },
    };
  }

  return { result: { id: studentId, status: 'created' } };
}

export async function POST(req: NextRequest) {
  try {
    // 1. 호스트 토큰 및 오답노트 모듈 이용 권한 검증
    const auth = await verifyHostRequest(req, supabaseAdmin);
    if (!auth.ok) {
      return NextResponse.json(
        { success: false, error_code: auth.errorCode, error: auth.error },
        { status: auth.status }
      );
    }

    const academyId = auth.academyId;

    // 2. 요청 Body 파싱 및 배열 유효성 확인
    const body = await req.json();
    if (!body || !Array.isArray(body.students)) {
      return NextResponse.json(
        { success: false, error_code: 'INVALID_PAYLOAD', error: 'students 배열이 필요합니다.' },
        { status: 400 }
      );
    }

    const students: StudentSyncPayload[] = body.students;
    if (students.length === 0) {
      return NextResponse.json({
        success: true,
        synced_count: 0,
        failed_count: 0,
        results: [],
        errors: [],
      });
    }

    // 3. 교사 및 기존 학생 정보 일괄 사전 조회
    const [teacherMap, existingStudentsMap] = await Promise.all([
      prefetchTeacherMap(supabaseAdmin, students, academyId),
      prefetchExistingStudents(supabaseAdmin, students),
    ]);

    // 4. 각 학생 데이터 동기화 처리
    const results: SyncResult[] = [];
    const errors: SyncError[] = [];

    for (const item of students) {
      const { result, error } = await syncSingleStudent(
        supabaseAdmin,
        item,
        academyId,
        teacherMap,
        existingStudentsMap
      );
      if (result) results.push(result);
      if (error) errors.push(error);
    }

    return NextResponse.json({
      success: errors.length === 0,
      synced_count: results.length,
      failed_count: errors.length,
      results,
      errors,
    });
  } catch (err: any) {
    console.error('[students/sync] Fatal Exception:', err);
    return NextResponse.json(
      { success: false, error: '서버 내부 오류가 발생했습니다.' },
      { status: 500 }
    );
  }
}
