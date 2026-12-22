import { ATTENDANCE_STATUS } from '@/lib/sessionFieldMap';

export interface LiveCardAttendanceReason {
  kind: 'absent' | 'early_leave' | 'late';
  label: string;
  reason: string;
}

const SYSTEM_INTERNAL_REASONS = new Set(['시간 변경']);
const EARLY_LEAVE_LINE_PATTERN = /^조퇴\s*(?:\(\s*(.*)\s*\))?\s*$/;

function sanitizeReason(raw: unknown): string {
  const text = String(raw ?? '').trim();
  if (!text || SYSTEM_INTERNAL_REASONS.has(text)) return '';
  return text;
}

/**
 * Live 학생 카드에 표시할 결석·조퇴·지각 사유를 추출합니다.
 * - 결석 / 지각: todaySession.attendance_reason
 * - 조퇴: todaySession.completed_classwork_text 내 "조퇴(사유)" 우선, 없으면 attendance_reason fallback
 */
export function getLiveCardAttendanceReason(
  status: string,
  todaySession?: {
    attendance_reason?: string | null;
    completed_classwork_text?: string | null;
  } | null
): LiveCardAttendanceReason | null {
  if (!status || !todaySession) return null;

  const isAbsent = status.startsWith(ATTENDANCE_STATUS.ABSENT);
  const isEarlyLeave = status.startsWith(ATTENDANCE_STATUS.EARLY_LEAVE);
  const isLate = status.startsWith(ATTENDANCE_STATUS.LATE);

  if (!isAbsent && !isEarlyLeave && !isLate) return null;

  if (isEarlyLeave) {
    const progress = String(todaySession.completed_classwork_text || '').trim();
    if (progress) {
      const lines = progress.split('\n');
      for (const line of lines) {
        const match = line.trim().match(EARLY_LEAVE_LINE_PATTERN);
        if (match && match[1]) {
          const parsed = sanitizeReason(match[1]);
          if (parsed) {
            return { kind: 'early_leave', label: '조퇴', reason: parsed };
          }
        }
      }
    }
    const fallback = sanitizeReason(todaySession.attendance_reason);
    return fallback ? { kind: 'early_leave', label: '조퇴', reason: fallback } : null;
  }

  const reason = sanitizeReason(todaySession.attendance_reason);
  if (!reason) return null;

  if (isAbsent) {
    return { kind: 'absent', label: '결석', reason };
  }
  return { kind: 'late', label: '지각', reason };
}
