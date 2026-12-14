import { supabase } from '@/lib/supabase';
import { CatalogChapterMeta } from '@/lib/quizCatalogFilter';
import {
  appendTodayTestLine,
  BatchQuizRowItem,
  BatchQuizTargetPayload,
  formatQuizTodayTestLine,
} from '@/lib/quizBatchPlanner';

/** 교재별 단원 목록을 카탈로그 API에서 조회 (캐시 Map 재사용) */
async function fetchChaptersCached(
  bookcode: string,
  cache: Map<string, CatalogChapterMeta[]>
): Promise<CatalogChapterMeta[]> {
  if (cache.has(bookcode)) return cache.get(bookcode)!;
  try {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    if (!token) return [];
    const res = await fetch(`/api/quiz-requests/catalog?bookcode=${encodeURIComponent(bookcode)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return [];
    const json = await res.json();
    const chapters = Array.isArray(json?.chapters) ? (json.chapters as CatalogChapterMeta[]) : [];
    cache.set(bookcode, chapters);
    return chapters;
  } catch {
    return [];
  }
}

export interface AppendQuizTodayTestParams {
  bookcode: string;
  bookName: string;
  startPage: number;
  endPage: number;
  problemCount: number;
  sectionNames?: string[];
  chapterNames?: string[];
  currentTestText: string;
  chapterCache?: Map<string, CatalogChapterMeta[]>;
  onSaveTestText: (nextText: string, prevText: string) => Promise<unknown> | unknown;
}

/**
 * 퀴즈 1건 완료 시 기존 오늘 테스트(test_id) 기록 아래 줄에 새 퀴즈 줄을 덧붙인다.
 * 기존 테스트 기록은 절대 덮어쓰지 않고 줄바꿈으로 누적하며, 동일 줄 중복을 방지한다.
 * (개별 QuizRequestModal 및 일괄 BatchQuizRequestModal 공용)
 */
export async function appendQuizLineToTodayTest(
  params: AppendQuizTodayTestParams
): Promise<{ appended: boolean; nextText: string; newLine: string }> {
  const {
    bookcode,
    bookName,
    startPage,
    endPage,
    problemCount,
    sectionNames,
    chapterNames,
    currentTestText,
    chapterCache,
    onSaveTestText,
  } = params;

  let resolvedChapters = chapterNames;
  if (!resolvedChapters) {
    const cache = chapterCache || new Map<string, CatalogChapterMeta[]>();
    const chapters = await fetchChaptersCached(bookcode, cache);
    resolvedChapters = chapters
      .filter((ch) => ch.start_page <= endPage && ch.end_page >= startPage)
      .map((ch) => ch.chapter_name);
  }

  const newLine = formatQuizTodayTestLine({
    bookName,
    chapterNames: resolvedChapters,
    startPage,
    endPage,
    problemCount,
    sectionNames,
  });

  const prevText = currentTestText || '';
  const nextText = appendTodayTestLine(prevText, newLine);
  if (nextText === prevText) {
    return { appended: false, nextText: prevText, newLine };
  }

  await onSaveTestText(nextText, prevText);
  return { appended: true, nextText, newLine };
}

/**
 * 일괄 퀴즈 1건 완료 시 해당 학생의 오늘 테스트(test_id) 아래 줄에 퀴즈 기록을 추가한다.
 * 기존 테스트 기록은 절대 덮어쓰지 않고 줄바꿈으로 아래에 덧붙인다.
 */
export async function appendCompletedQuizToTodayTest(params: {
  item: BatchQuizTargetPayload;
  row: BatchQuizRowItem | undefined;
  chapterCache: Map<string, CatalogChapterMeta[]>;
  latestTestMap: Map<string, string>;
  onBatchSave?: (updates: Array<{ studentId: string; newData: Record<string, unknown>; prevData: Record<string, unknown> }>) => Promise<unknown> | unknown;
}): Promise<void> {
  const { item, row, chapterCache, latestTestMap, onBatchSave } = params;
  if (!row || !onBatchSave) return;

  const rowStudentId = row.student.id;
  const prevText =
    latestTestMap.get(rowStudentId) ??
    row.student.todaySession?.test_id ??
    row.student.todaySession?.test_status ??
    '';

  await appendQuizLineToTodayTest({
    bookcode: item.bookcode,
    bookName: item.bookName,
    startPage: item.startPage,
    endPage: item.endPage,
    problemCount: item.problemCount,
    sectionNames: item.filtersJson?.section_names,
    currentTestText: prevText,
    chapterCache,
    onSaveTestText: async (nextText, beforeText) => {
      latestTestMap.set(rowStudentId, nextText);
      await onBatchSave([
        {
          studentId: rowStudentId,
          newData: { test_id: nextText },
          prevData: { test_id: beforeText },
        },
      ]);
    },
  });
}
