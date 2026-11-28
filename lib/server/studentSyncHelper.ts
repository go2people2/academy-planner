import { SupabaseClient } from '@supabase/supabase-js';

export const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface StudentSyncPayload {
  id: string;
  name?: string;
  school?: string | null;
  grade?: string | null;
  teacher_id?: string | null;
}

export interface SyncResult {
  id: string;
  status: 'created' | 'updated';
}

export interface SyncError {
  id: string;
  error_code: string;
  message: string;
}

export interface ExistingStudentRecord {
  id: string;
  academy_id: string;
  is_deleted: boolean;
  name: string;
  school: string | null;
  grade: string | null;
  teacher_id: string | null;
}

/** 선택 문자열 필드를 trim하고 빈 문자열이면 null로 정규화 */
export function normalizeOptionalText(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = String(value).trim();
  return trimmed || null;
}

/** 담당 교사 ID의 형식, 학원 소속, 퇴사 여부를 검증 */
export function validateTeacherAssignment(
  studentId: string,
  teacherId: string | null | undefined,
  teacherMap: Map<string, { id: string; is_deleted: boolean }>
): SyncError | null {
  if (teacherId === undefined || teacherId === null) return null;

  if (!UUID_REGEX.test(teacherId)) {
    return {
      id: studentId,
      error_code: 'INVALID_TEACHER',
      message: '지정한 담당 교사의 ID 형식이 올바르지 않습니다.',
    };
  }

  const teacherInfo = teacherMap.get(teacherId);
  if (!teacherInfo) {
    return {
      id: studentId,
      error_code: 'INVALID_TEACHER',
      message: '지정한 담당 교사를 찾을 수 없거나 다른 학원 소속입니다.',
    };
  }

  if (teacherInfo.is_deleted) {
    return {
      id: studentId,
      error_code: 'TEACHER_RETIRED',
      message: '퇴사 처리된 교사에게는 학생을 배정할 수 없습니다.',
    };
  }

  return null;
}

/** 기존 학생 부분 갱신용 payload 생성 (school은 비어 있지 않을 때만 갱신) */
export function buildStudentUpdatePayload(
  item: StudentSyncPayload,
  existing: ExistingStudentRecord
): { payload: Record<string, unknown>; error?: SyncError } {
  const payload: Record<string, unknown> = {};

  if (item.name !== undefined) {
    const trimmedName = String(item.name).trim();
    if (!trimmedName) {
      return {
        payload,
        error: {
          id: item.id,
          error_code: 'INVALID_NAME',
          message: '학생 이름은 공백일 수 없습니다.',
        },
      };
    }
    if (trimmedName !== existing.name) {
      payload.name = trimmedName;
    }
  }

  // 기존 AMS 학교 정보가 빈 값으로 덮어써지지 않도록 비어 있지 않을 때만 반영
  if (item.school !== undefined) {
    const cleanSchool = normalizeOptionalText(item.school);
    if (cleanSchool !== null && cleanSchool !== existing.school) {
      payload.school = cleanSchool;
    }
  }

  if (item.grade !== undefined) {
    const cleanGrade = normalizeOptionalText(item.grade);
    if (cleanGrade !== existing.grade) {
      payload.grade = cleanGrade;
    }
  }

  if (item.teacher_id !== undefined) {
    const cleanTeacher = item.teacher_id || null;
    if (cleanTeacher !== existing.teacher_id) {
      payload.teacher_id = cleanTeacher;
    }
  }

  return { payload };
}

/** 신규 학생 등록용 insert payload 생성 */
export function buildStudentInsertPayload(
  item: StudentSyncPayload,
  academyId: string
): { payload?: Record<string, unknown>; error?: SyncError } {
  const cleanName = item.name !== undefined ? String(item.name).trim() : '';
  if (!cleanName) {
    return {
      error: {
        id: item.id,
        error_code: 'INVALID_NAME',
        message: '신규 학생의 이름은 필수이며 공백일 수 없습니다.',
      },
    };
  }

  return {
    payload: {
      id: item.id,
      academy_id: academyId,
      name: cleanName,
      school: normalizeOptionalText(item.school),
      grade: normalizeOptionalText(item.grade),
      teacher_id: item.teacher_id || null,
      course: null,
      class_name: null,
      class_days: [],
      day_schedules: {},
      assigned_books: [],
      is_deleted: false,
      registration_date: new Date().toISOString().split('T')[0],
    },
  };
}

/** 교사 ID 유효성 및 퇴사 여부 일괄 확인 */
export async function prefetchTeacherMap(
  supabaseAdmin: SupabaseClient,
  students: StudentSyncPayload[],
  academyId: string
): Promise<Map<string, { id: string; is_deleted: boolean }>> {
  const teacherIds = Array.from(
    new Set(
      students
        .map((s) => s.teacher_id)
        .filter((tid): tid is string => typeof tid === 'string' && UUID_REGEX.test(tid))
    )
  );

  if (teacherIds.length === 0) return new Map();

  const { data } = await supabaseAdmin
    .from('ams_teachers')
    .select('id, is_deleted')
    .eq('academy_id', academyId)
    .in('id', teacherIds);

  const map = new Map<string, { id: string; is_deleted: boolean }>();
  (data || []).forEach((t: { id: string; is_deleted: boolean }) => {
    map.set(t.id, { id: t.id, is_deleted: !!t.is_deleted });
  });

  return map;
}

/** 기존 학생 정보 일괄 확인 */
export async function prefetchExistingStudents(
  supabaseAdmin: SupabaseClient,
  students: StudentSyncPayload[]
): Promise<Map<string, ExistingStudentRecord>> {
  const studentIds = Array.from(
    new Set(
      students
        .map((s) => s.id)
        .filter((sid): sid is string => typeof sid === 'string' && UUID_REGEX.test(sid))
    )
  );

  if (studentIds.length === 0) return new Map();

  const { data } = await supabaseAdmin
    .from('ams_students')
    .select('id, academy_id, is_deleted, name, school, grade, teacher_id')
    .in('id', studentIds);

  const map = new Map<string, ExistingStudentRecord>();
  (data || []).forEach((s: ExistingStudentRecord) => map.set(s.id, s));
  return map;
}
