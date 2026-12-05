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

  const chapters = await fetchChaptersCached(item.bookcode, chapterCache);
  const matchedChapters = chapters
    .filter((ch) => ch.start_page <= item.endPage && ch.end_page >= item.startPage)
    .map((ch) => ch.chapter_name);

  const newLine = formatQuizTodayTestLine({
    bookName: item.bookName,
    chapterNames: matchedChapters,
    startPage: item.startPage,
    endPage: item.endPage,
    problemCount: item.problemCount,
    sectionNames: item.filtersJson?.section_names,
  });

  const rowStudentId = row.student.id;
  const prevText =
    latestTestMap.get(rowStudentId) ??
    row.student.todaySession?.test_id ??
    row.student.todaySession?.test_status ??
    '';

  const nextText = appendTodayTestLine(prevText, newLine);
  if (nextText === prevText) return;

  latestTestMap.set(rowStudentId, nextText);
  await onBatchSave([
    {
      studentId: rowStudentId,
      newData: { test_id: nextText },
      prevData: { test_id: prevText },
    },
  ]);
}
