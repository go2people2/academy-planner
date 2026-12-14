import {
  parseQuizReadiness,
  HomeworkJsonLike,
  ParsedQuizCandidate,
  TextbookLike,
} from './quizRequestParser';
import { QuizFiltersJson } from './quizCatalogFilter';
import { extractRealStudentId } from './rowIdentity';
import { ATTENDANCE_STATUS, normalizeAttendanceStatus } from './sessionFieldMap';
import { isValidHomeworkText } from './studentDataEnricher';

export type BatchQuizSourceKey = 'review' | 'prev_review' | 'prev_review_2' | 'completed' | 'assign';
export type BatchQuizSkipCategory = 'no_record' | 'absent_or_invalid' | 'duplicate' | 'unmatched';

export interface BatchQuizHistoryLogLike {
  date?: string | null;
  session_date?: string | null;
  course_name?: string | null;
  attendance_status?: string | null;
  homework_json?: HomeworkJsonLike[] | null;
  homework_text?: string | null;
}

export interface BatchQuizStudentLike {
  id: string;
  originalId?: string;
  name: string;
  courseName?: string;
  assigned_books?: string[];
  book_courses?: Record<string, string>;
  allLogs?: BatchQuizHistoryLogLike[] | null;
  lastSession?: {
    date?: string | null;
    session_date?: string | null;
    homework_json?: HomeworkJsonLike[] | null;
    homework_text?: string | null;
  } | null;
  todaySession?: {
    test_id?: string | null;
    test_status?: string | null;
    completed_classwork_json?: HomeworkJsonLike[] | null;
    completed_classwork_text?: string | null;
    homework_json?: HomeworkJsonLike[] | null;
    homework_text?: string | null;
  } | null;
}

export interface BatchQuizRowItem {
  rowKey: string;
  studentId: string;
  studentName: string;
  courseLabel?: string;
  sourceDate?: string;
  ready: boolean;
  isDuplicate: boolean;
  skipCategory?: BatchQuizSkipCategory;
  reason?: string;
  bookcode?: string;
  bookName?: string;
  startPage?: number;
  endPage?: number;
  candidates: ParsedQuizCandidate[];
  student: BatchQuizStudentLike;
}

export interface BatchQuizTargetPayload {
  rowKey: string;
  studentId: string;
  studentName: string;
  bookcode: string;
  bookName: string;
  startPage: number;
  endPage: number;
  problemCount: number;
  filtersJson?: QuizFiltersJson | null;
}

const NON_ATTENDED_STATUSES: readonly string[] = [
  ATTENDANCE_STATUS.ABSENT,
  ATTENDANCE_STATUS.EXCLUDED,
  ATTENDANCE_STATUS.CANCELED,
];

function isNonAttendedLog(log: BatchQuizHistoryLogLike): boolean {
  const norm = normalizeAttendanceStatus(log.attendance_status);
  return NON_ATTENDED_STATUSES.some((s) => norm.startsWith(s));
}

function hasValidHomeworkJson(json?: HomeworkJsonLike[] | null): boolean {
  return (
    Array.isArray(json) &&
    json.some((item) => Boolean((item?.range || '').trim() || (item?.book_name || '').trim()))
  );
}

function hasValidHomeworkContent(log: BatchQuizHistoryLogLike): boolean {
  if (log.homework_text && isValidHomeworkText(log.homework_text)) return true;
  if (hasValidHomeworkJson(log.homework_json)) return true;
  return false;
}

function getSourceData(
  student: BatchQuizStudentLike,
  sourceKey: BatchQuizSourceKey,
  selectedDate?: string
): {
  homeworkJson?: HomeworkJsonLike[] | null;
  homeworkText?: string | null;
  sourceDate?: string;
  emptySkipCategory?: 'no_record' | 'absent_or_invalid';
} {
  if (sourceKey === 'prev_review' || sourceKey === 'prev_review_2') {
    const targetCourse = (student.courseName || '정규').trim();
    const allCoursePastLogs = (student.allLogs || [])
      .filter((l) => {
        const lDate = String(l.date || l.session_date || '').trim();
        if (!lDate) return false;
        if (selectedDate && lDate >= selectedDate) return false;
        const lCourse = (l.course_name || '정규').trim();
        return lCourse === targetCourse;
      })
      .sort((a, b) =>
        String(b.date || b.session_date || '').localeCompare(String(a.date || a.session_date || ''))
      );

    const validPastLogs = allCoursePastLogs.filter(
      (l) => !isNonAttendedLog(l) && hasValidHomeworkContent(l)
    );
    const targetIdx = sourceKey === 'prev_review' ? 1 : 2;
    const picked = validPastLogs[targetIdx];
    if (!picked) {
      const hadRawLogsButFiltered = allCoursePastLogs.length > targetIdx;
      return {
        homeworkJson: null,
        homeworkText: null,
        sourceDate: undefined,
        emptySkipCategory: hadRawLogsButFiltered ? 'absent_or_invalid' : 'no_record',
      };
    }
    return {
      homeworkJson: picked.homework_json,
      homeworkText: picked.homework_text,
      sourceDate: String(picked.date || picked.session_date || '').trim() || undefined,
    };
  }

  let homeworkJson: HomeworkJsonLike[] | null | undefined;
  let homeworkText: string | null | undefined;
  let sourceDate: string | undefined;

  if (sourceKey === 'completed') {
    homeworkJson = student.todaySession?.completed_classwork_json;
    homeworkText = student.todaySession?.completed_classwork_text;
  } else if (sourceKey === 'assign') {
    homeworkJson = student.todaySession?.homework_json;
    homeworkText = student.todaySession?.homework_text;
  } else {
    homeworkJson = student.lastSession?.homework_json;
    homeworkText = student.lastSession?.homework_text;
    sourceDate =
      String(student.lastSession?.date || student.lastSession?.session_date || '').trim() ||
      undefined;
  }

  const trimmedText = (homeworkText || '').trim();
  const hasJson = hasValidHomeworkJson(homeworkJson);
  if (!trimmedText && !hasJson) {
    return { homeworkJson, homeworkText, sourceDate, emptySkipCategory: 'no_record' };
  }
  if (trimmedText && !hasJson && !isValidHomeworkText(trimmedText)) {
    return { homeworkJson, homeworkText, sourceDate, emptySkipCategory: 'absent_or_invalid' };
  }
  return { homeworkJson, homeworkText, sourceDate };
}

/**
 * 일괄 퀴즈 대상 학생 목록을 파싱하고,
 * 같은 학생이 여러 행에 있을 때 동일 교재+동일 범위 중복을 표시한다.
 */
export function buildBatchQuizRows(params: {
  students: BatchQuizStudentLike[];
  sourceKey: BatchQuizSourceKey;
  masterTextbooks: TextbookLike[];
  selectedDate?: string;
}): BatchQuizRowItem[] {
  const { students, sourceKey, masterTextbooks, selectedDate } = params;
  const seenKeys = new Set<string>();

  return students.map((student, idx) => {
    const realId = student.originalId || extractRealStudentId(student.id);
    const src = getSourceData(student, sourceKey, selectedDate);
    const readiness = parseQuizReadiness({
      homeworkJson: src.homeworkJson,
      homeworkText: src.homeworkText,
      masterTextbooks,
    });

    let isDuplicate = false;
    let reason = readiness.reason;

    if (readiness.ready && readiness.bookcode && readiness.startPage && readiness.endPage) {
      const dedupeKey = `${realId}|${readiness.bookcode}|${readiness.startPage}|${readiness.endPage}`;
      if (seenKeys.has(dedupeKey)) {
        isDuplicate = true;
        reason = '동일 학생·교재·범위 중복';
      } else {
        seenKeys.add(dedupeKey);
      }
    }

    let skipCategory: BatchQuizSkipCategory | undefined;
    if (isDuplicate) {
      skipCategory = 'duplicate';
    } else if (!readiness.ready) {
      skipCategory = src.emptySkipCategory || 'unmatched';
    }

    return {
      rowKey: `${student.id}__${idx}`,
      studentId: realId,
      studentName: student.name,
      courseLabel: student.courseName || undefined,
      sourceDate: src.sourceDate,
      ready: readiness.ready && !isDuplicate,
      isDuplicate,
      skipCategory,
      reason,
      bookcode: readiness.bookcode,
      bookName: readiness.bookName,
      startPage: readiness.startPage,
      endPage: readiness.endPage,
      candidates: readiness.candidates,
      student,
    };
  });
}

/** 전송 직전 동일 학생 + 동일 교재 + 동일 범위 중복 제거 */
export function dedupeBatchTargets(
  targets: BatchQuizTargetPayload[]
): { unique: BatchQuizTargetPayload[]; skippedRowKeys: string[] } {
  const seen = new Set<string>();
  const unique: BatchQuizTargetPayload[] = [];
  const skippedRowKeys: string[] = [];

  for (const t of targets) {
    const key = `${t.studentId}|${t.bookcode}|${t.startPage}|${t.endPage}`;
    if (seen.has(key)) {
      skippedRowKeys.push(t.rowKey);
      continue;
    }
    seen.add(key);
    unique.push(t);
  }
  return { unique, skippedRowKeys };
}

/**
 * 오늘 테스트(test_id) 기록용 표준 1줄 생성
 * 형식: - 교재명 [단원][p.시작~끝] 퀴즈 : /문항수 ,, 소단원1, 소단원2
 */
export function formatQuizTodayTestLine(params: {
  bookName: string;
  chapterNames?: string[];
  startPage: number;
  endPage: number;
  problemCount: number;
  sectionNames?: string[];
}): string {
  const { bookName, chapterNames = [], startPage, endPage, problemCount, sectionNames = [] } = params;
  const cleanChapters = chapterNames.map((c) => c.trim()).filter(Boolean);
  const chapterPart =
    cleanChapters.length === 1
      ? `[${cleanChapters[0]}]`
      : cleanChapters.length > 1
        ? `[${cleanChapters[0]} 외 ${cleanChapters.length - 1}개]`
        : '';
  const cleanSections = sectionNames.map((s) => s.trim()).filter(Boolean);
  const memoPart = cleanSections.length > 0 ? ` ,, ${cleanSections.join(', ')}` : '';
  return `- ${bookName.trim()} ${chapterPart}[p.${startPage}~${endPage}] 퀴즈 : /${problemCount}${memoPart}`;
}

/** 기존 오늘 테스트 기록을 보존하며 맨 아래 줄에 새 퀴즈 줄 추가 (동일 줄 중복 방지) */
export function appendTodayTestLine(existingText: string | null | undefined, newLine: string): string {
  const trimmedNew = newLine.trim();
  const base = (existingText || '').trimEnd();
  if (!base) return trimmedNew;
  const existingLines = base.split('\n').map((l) => l.trim());
  if (existingLines.includes(trimmedNew)) return base;
  return `${base}\n${trimmedNew}`;
}
