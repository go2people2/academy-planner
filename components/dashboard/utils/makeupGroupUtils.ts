export interface MakeupSessionRecord {
  id: any;
  student_id: string;
  student_name?: string;
  session_date: string;
  attendance_status?: string | null;
  moved_to_hour?: number | string | null;
  special_notes?: string | null;
  course_name?: string | null;
  makeup_group_id?: string | null;
  makeup_time_range?: string | null;
  is_pure_makeup?: boolean | null;
  [key: string]: any;
}

export interface MakeupGroup {
  groupKey: string;
  makeupGroupId: string | null;
  date: string;
  time: string;
  items: MakeupSessionRecord[];
}

/**
 * 보강 세션에서 시작~종료 시간 문자열을 추출합니다.
 * 우선순위: makeup_time_range -> attendance_status('보강:HH:MM~HH:MM') -> moved_to_hour 폴백
 */
export function getMakeupTimeKey(makeup: MakeupSessionRecord): string {
  const savedRange = (makeup.makeup_time_range || '').trim();
  if (savedRange) {
    return savedRange;
  }

  const status = (makeup.attendance_status || '').trim();
  if (status.startsWith('보강:')) {
    const parsed = status.replace('보강:', '').trim();
    if (parsed) return parsed;
  }

  if (status.includes(':')) {
    const match = status.match(/(\d{1,2}:\d{2}(?:~\d{1,2}:\d{2})?)/);
    if (match) return match[1];
  }

  if (makeup.moved_to_hour !== undefined && makeup.moved_to_hour !== null) {
    const h = typeof makeup.moved_to_hour === 'number'
      ? makeup.moved_to_hour
      : parseInt(String(makeup.moved_to_hour), 10);
    if (!isNaN(h)) {
      return `${String(h).padStart(2, '0')}:00`;
    }
  }

  return '시간 미지정';
}

/**
 * 보강 카드 그룹핑 키를 생성합니다.
 * - makeup_group_id가 있으면 해당 그룹 ID 기준으로만 묶음
 * - 기존 레거시(NULL) 데이터는 날짜 | 시작~종료 | 사유 기준으로 폴백
 */
export function getMakeupGroupKey(makeup: MakeupSessionRecord): string {
  const groupId = (makeup.makeup_group_id || '').trim();
  if (groupId) {
    return `gid:${groupId}`;
  }

  const timeKey = getMakeupTimeKey(makeup);
  const notesKey = (makeup.special_notes || '').trim();
  return `legacy:${makeup.session_date}|${timeKey}|${notesKey}`;
}

/**
 * 보강 세션 목록을 그룹 카드로 묶고 날짜(최신순) -> 시간(오름차순) 순으로 정렬합니다.
 */
export function groupMakeupSessions(makeups: MakeupSessionRecord[]): MakeupGroup[] {
  const groups: Record<string, MakeupGroup> = {};

  for (const makeup of makeups) {
    const timeKey = getMakeupTimeKey(makeup);
    const groupKey = getMakeupGroupKey(makeup);

    if (!groups[groupKey]) {
      groups[groupKey] = {
        groupKey,
        makeupGroupId: (makeup.makeup_group_id || '').trim() || null,
        date: makeup.session_date,
        time: timeKey,
        items: [],
      };
    }
    groups[groupKey].items.push(makeup);
  }

  return Object.values(groups).sort((a, b) => {
    const dateCompare = b.date.localeCompare(a.date);
    if (dateCompare !== 0) return dateCompare;
    return a.time.localeCompare(b.time);
  });
}

/**
 * 보강 사유 문자열("[유형] (사유)")에서 유형과 사유를 파싱합니다.
 */
export function parseMakeupNotes(notes?: string | null): { type: string; reason: string } {
  const raw = (notes || '').trim();
  const typeMatch = raw.match(/^\[(.*?)\]/);
  const type = typeMatch ? typeMatch[1] : '진도 보강';

  let reason = '';
  if (raw.includes('(') && raw.includes(')')) {
    reason = raw.substring(raw.indexOf('(') + 1, raw.lastIndexOf(')')).trim();
  }
  return { type, reason };
}

/**
 * 동일 학생/날짜/과목/시작시(moved_to_hour)에 이미 등록된 다른 보강과의 충돌 여부를 검사합니다.
 */
export function findMakeupSlotConflicts(
  existingMakeups: MakeupSessionRecord[],
  candidates: Array<{ studentId: string; studentName?: string; courseName?: string }>,
  sessionDate: string,
  hour: number,
  excludeIds: Array<string | number> = []
): MakeupSessionRecord[] {
  const excludeSet = new Set(excludeIds.map(id => String(id)));
  const conflicts: MakeupSessionRecord[] = [];

  for (const cand of candidates) {
    const targetCourse = cand.courseName || '정규';
    const hit = existingMakeups.find((m) => {
      if (excludeSet.has(String(m.id))) return false;
      const mHour = m.moved_to_hour !== null && m.moved_to_hour !== undefined
        ? Number(m.moved_to_hour)
        : null;
      return (
        String(m.student_id) === String(cand.studentId) &&
        m.session_date === sessionDate &&
        (m.course_name || '정규') === targetCourse &&
        mHour === hour
      );
    });
    if (hit) conflicts.push(hit);
  }

  return conflicts;
}
