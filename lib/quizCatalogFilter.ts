export interface CatalogProblemMeta {
  page: number;
  section_name: string;
}

export interface CatalogChapterMeta {
  chapter_code: string;
  chapter_name: string;
  start_page: number;
  end_page: number;
  problem_count: number;
}

export interface ExcludedPageRange {
  start_page: number;
  end_page: number;
}

export interface QuizFiltersJson {
  section_names?: string[];
  excluded_ranges?: ExcludedPageRange[];
}

export interface SectionCountSummary {
  name: string;
  totalCount: number;
  afterExcludeCount: number;
}

export interface QuizPoolSummary {
  totalInRange: number;
  afterExcludeCount: number;
  remainingCount: number;
  effectiveDrawCount: number;
  sections: SectionCountSummary[];
  isSectionFiltered: boolean;
  isPageExcluded: boolean;
}

/** 주어진 페이지가 제외 구간 중 하나에 포함되는지 판별 */
export function isPageInExcludedRanges(
  page: number,
  excludedRanges: ExcludedPageRange[]
): boolean {
  return excludedRanges.some(
    (r) =>
      Number.isInteger(r.start_page) &&
      Number.isInteger(r.end_page) &&
      r.start_page >= 1 &&
      r.end_page >= r.start_page &&
      page >= r.start_page &&
      page <= r.end_page
  );
}

/**
 * 카탈로그 문항 메타정보 + 제외 페이지 + 제외된 소단원 목록으로
 * 전체 문항 수 / 코너별 문항 수 / 필터 후 남은 문항 수 / 실제 출제 문항 수를 계산한다.
 */
export function computeQuizPoolSummary(params: {
  problems: CatalogProblemMeta[];
  excludedRanges: ExcludedPageRange[];
  disabledSections: string[];
  problemCount: number;
}): QuizPoolSummary {
  const { problems, excludedRanges, disabledSections, problemCount } = params;
  const validExcludes = excludedRanges.filter(
    (r) =>
      Number.isInteger(r.start_page) &&
      Number.isInteger(r.end_page) &&
      r.start_page >= 1 &&
      r.end_page >= r.start_page
  );
  const disabledSet = new Set(disabledSections);

  const sectionOrder: string[] = [];
  const sectionMap = new Map<string, { totalCount: number; afterExcludeCount: number }>();

  let afterExcludeCount = 0;
  let remainingCount = 0;

  for (const p of problems) {
    const secName = (p.section_name || '').trim() || '기타';
    let entry = sectionMap.get(secName);
    if (!entry) {
      entry = { totalCount: 0, afterExcludeCount: 0 };
      sectionMap.set(secName, entry);
      sectionOrder.push(secName);
    }
    entry.totalCount += 1;

    if (!isPageInExcludedRanges(p.page, validExcludes)) {
      entry.afterExcludeCount += 1;
      afterExcludeCount += 1;
      if (!disabledSet.has(secName)) {
        remainingCount += 1;
      }
    }
  }

  const sections: SectionCountSummary[] = sectionOrder.map((name) => {
    const entry = sectionMap.get(name)!;
    return {
      name,
      totalCount: entry.totalCount,
      afterExcludeCount: entry.afterExcludeCount,
    };
  });

  const activeSectionsCount = sections.filter((s) => !disabledSet.has(s.name)).length;
  const isSectionFiltered = sections.length > 0 && activeSectionsCount < sections.length;
  const isPageExcluded = validExcludes.length > 0 && afterExcludeCount < problems.length;

  return {
    totalInRange: problems.length,
    afterExcludeCount,
    remainingCount,
    effectiveDrawCount: Math.min(remainingCount, Math.max(0, problemCount)),
    sections,
    isSectionFiltered,
    isPageExcluded,
  };
}

/** 서버 전송용 filters_json 생성 (필터가 전혀 없으면 null 반환해 하위 호환 유지) */
export function buildQuizFiltersJson(params: {
  allSectionNames: string[];
  disabledSections: string[];
  excludedRanges: ExcludedPageRange[];
}): QuizFiltersJson | null {
  const { allSectionNames, disabledSections, excludedRanges } = params;
  const disabledSet = new Set(disabledSections);
  const selectedSections = allSectionNames.filter((name) => !disabledSet.has(name));
  const isSectionFiltered =
    allSectionNames.length > 0 && selectedSections.length < allSectionNames.length;

  const validExcludes = excludedRanges.filter(
    (r) =>
      Number.isInteger(r.start_page) &&
      Number.isInteger(r.end_page) &&
      r.start_page >= 1 &&
      r.end_page >= r.start_page
  );

  if (!isSectionFiltered && validExcludes.length === 0) {
    return null;
  }

  const result: QuizFiltersJson = {};
  if (isSectionFiltered) {
    result.section_names = selectedSections;
  }
  if (validExcludes.length > 0) {
    result.excluded_ranges = validExcludes;
  }
  return result;
}
