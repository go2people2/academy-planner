import {
  parseQuizReadiness,
  HomeworkJsonLike,
  ParsedQuizCandidate,
  TextbookLike,
} from './quizRequestParser';
import { QuizFiltersJson } from './quizCatalogFilter';
import { extractRealStudentId } from './rowIdentity';

export type BatchQuizSourceKey = 'review' | 'completed' | 'assign';

export interface BatchQuizStudentLike {
  id: string;
  originalId?: string;
  name: string;
  courseName?: string;
  assigned_books?: string[];
  lastSession?: {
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
  ready: boolean;
  isDuplicate: boolean;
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

function getSourceData(student: BatchQuizStudentLike, sourceKey: BatchQuizSourceKey) {
  if (sourceKey === 'completed') {
    return {
      homeworkJson: student.todaySession?.completed_classwork_json,
      homeworkText: student.todaySession?.completed_classwork_text,
    };
  }
  if (sourceKey === 'assign') {
    return {
      homeworkJson: student.todaySession?.homework_json,
      homeworkText: student.todaySession?.homework_text,
    };
  }
  return {
    homeworkJson: student.lastSession?.homework_json,
    homeworkText: student.lastSession?.homework_text,
  };
}

/**
 * 일괄 퀴즈 대상 학생 목록을 파싱하고,
 * 같은 학생이 여러 행에 있을 때 동일 교재+동일 범위 중복을 표시한다.
 */
export function buildBatchQuizRows(params: {
  students: BatchQuizStudentLike[];
  sourceKey: BatchQuizSourceKey;
  masterTextbooks: TextbookLike[];
}): BatchQuizRowItem[] {
  const { students, sourceKey, masterTextbooks } = params;
  const seenKeys = new Set<string>();

  return students.map((student, idx) => {
    const realId = student.originalId || extractRealStudentId(student.id);
    const src = getSourceData(student, sourceKey);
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

    return {
      rowKey: `${student.id}__${idx}`,
      studentId: realId,
      studentName: student.name,
      courseLabel: student.courseName || undefined,
      ready: readiness.ready && !isDuplicate,
      isDuplicate,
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
