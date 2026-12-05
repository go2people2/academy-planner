export interface ParsedPageRange {
  startPage: number;
  endPage: number;
  label: string;
}

export interface ParsedQuizCandidate {
  bookcode: string;
  bookName: string;
  ranges: ParsedPageRange[];
}

export interface QuizReadinessResult {
  ready: boolean;
  reason?: string;
  bookcode?: string;
  bookName?: string;
  startPage?: number;
  endPage?: number;
  candidates: ParsedQuizCandidate[];
}

export interface TextbookLike {
  bookcode?: string;
  title?: string;
  custom_title?: string;
  has_hn?: boolean;
}

/**
 * 오답노트(has_hn) 기준 퀴즈 생성 가능 교재 필터링.
 * - masterTextbooks 중 일부라도 has_hn이 boolean으로 정의되어 있으면 has_hn === true인 교재만 반환
 * - 어떤 교재에도 has_hn이 정의되어 있지 않으면(모두 undefined) 필터를 끄고 전체 교재 반환
 */
export function filterQuizEligibleTextbooks<T extends TextbookLike>(
  masterTextbooks: T[]
): { books: T[]; isFilteredByHn: boolean } {
  const hasAnyHnFlag = masterTextbooks.some((b) => typeof b.has_hn === 'boolean');
  if (!hasAnyHnFlag) {
    return { books: masterTextbooks, isFilteredByHn: false };
  }
  return {
    books: masterTextbooks.filter((b) => b.has_hn === true),
    isFilteredByHn: true,
  };
}

const DEFAULT_QUIZ_COUNT = 8;
const QUIZ_COUNT_STORAGE_PREFIX = 'ams_quiz_default_count_';
const QUIZ_ADD_TODAY_TEST_PREFIX = 'ams_quiz_add_today_test_';

/** 선생님별 '오늘 테스트에 추가' 체크 상태 조회 */
export function getSavedQuizAddToTodayTest(teacherId?: string | null): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const key = `${QUIZ_ADD_TODAY_TEST_PREFIX}${teacherId || 'default'}`;
    return window.localStorage.getItem(key) === 'true';
  } catch {
    return false;
  }
}

/** 선생님별 '오늘 테스트에 추가' 체크 상태 저장 */
export function saveQuizAddToTodayTest(
  teacherId: string | null | undefined,
  enabled: boolean
): void {
  if (typeof window === 'undefined') return;
  try {
    const key = `${QUIZ_ADD_TODAY_TEST_PREFIX}${teacherId || 'default'}`;
    window.localStorage.setItem(key, enabled ? 'true' : 'false');
  } catch {
    // 무시
  }
}

/** 선생님별 기본 문항 수 조회 (기본값 8, 1~30 범위) */
export function getSavedQuizProblemCount(teacherId?: string | null): number {
  if (typeof window === 'undefined') return DEFAULT_QUIZ_COUNT;
  try {
    const key = `${QUIZ_COUNT_STORAGE_PREFIX}${teacherId || 'default'}`;
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? parseInt(raw, 10) : NaN;
    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 30) {
      return parsed;
    }
  } catch {
    // localStorage 접근 불가 시 기본값 유지
  }
  return DEFAULT_QUIZ_COUNT;
}

/** 선생님별 기본 문항 수 저장 */
export function saveQuizProblemCount(teacherId: string | null | undefined, count: number): void {
  if (typeof window === 'undefined') return;
  if (!Number.isInteger(count) || count < 1 || count > 30) return;
  try {
    const key = `${QUIZ_COUNT_STORAGE_PREFIX}${teacherId || 'default'}`;
    window.localStorage.setItem(key, String(count));
  } catch {
    // 무시
  }
}

/** 문자열에서 p.9~13, p9-13, 9~13, p12 등 페이지 구간 목록 추출 */
export function extractPageRangesFromText(rawText?: string | null): ParsedPageRange[] {
  if (!rawText) return [];
  const text = rawText
    .replace(/^\d{2}\.\d{2}\([월화수목금토일]\)(\s*\(N\))?/gm, '')
    .replace(/[초중고]\s*\d\s*[-~]\s*\d/g, '')
    .trim();
  if (!text) return [];

  const ranges: ParsedPageRange[] = [];
  const seen = new Set<string>();

  // 1) 범위 패턴 우선 (p.9~13, p9-13, 9~13, 9 - 13)
  const rangeRegex = /(?:p\.?\s*)?(\d{1,4})\s*[~\-–]\s*(?:p\.?\s*)?(\d{1,4})/gi;
  let match: RegExpExecArray | null;
  while ((match = rangeRegex.exec(text)) !== null) {
    const startPage = parseInt(match[1], 10);
    const endPage = parseInt(match[2], 10);
    if (startPage >= 1 && endPage >= startPage && endPage <= 2000) {
      const key = `${startPage}-${endPage}`;
      if (!seen.has(key)) {
        seen.add(key);
        ranges.push({ startPage, endPage, label: `p.${startPage}~${endPage}` });
      }
    }
  }

  // 2) 범위 패턴이 없을 때만 단일 페이지 패턴 (p.12, p12) 허용
  if (ranges.length === 0) {
    const singleRegex = /p\.?\s*(\d{1,4})(?!\s*[~\-–])/gi;
    while ((match = singleRegex.exec(text)) !== null) {
      const page = parseInt(match[1], 10);
      if (page >= 1 && page <= 2000) {
        const key = `${page}-${page}`;
        if (!seen.has(key)) {
          seen.add(key);
          ranges.push({ startPage: page, endPage: page, label: `p.${page}` });
        }
      }
    }
  }

  return ranges;
}

/** 교재명 또는 코드로 masterTextbooks에서 bookcode 매칭 */
function findTextbookMatch(
  rawBookOrText: string,
  masterTextbooks: TextbookLike[]
): { bookcode: string; bookName: string } | null {
  const cleaned = rawBookOrText.trim();
  if (!cleaned) return null;

  // 1) bookcode 완전 일치
  const byCode = masterTextbooks.find(
    (b) => b.bookcode && b.bookcode.toLowerCase() === cleaned.toLowerCase()
  );
  if (byCode?.bookcode) {
    return {
      bookcode: byCode.bookcode,
      bookName: byCode.custom_title || byCode.title || byCode.bookcode,
    };
  }

  // 2) 제목/별칭 포함 매칭 (긴 이름 우선으로 오매칭 방지)
  const lowerText = cleaned.toLowerCase();
  const sorted = [...masterTextbooks]
    .filter((b) => b.bookcode && (b.custom_title || b.title))
    .sort((a, b) => {
      const lenA = Math.max((a.custom_title || '').length, (a.title || '').length);
      const lenB = Math.max((b.custom_title || '').length, (b.title || '').length);
      return lenB - lenA;
    });

  for (const book of sorted) {
    const candidates = [book.custom_title, book.title]
      .filter((t): t is string => Boolean(t && t.trim().length >= 2))
      .map((t) => t.trim().toLowerCase());
    if (candidates.some((title) => lowerText.includes(title))) {
      return {
        bookcode: book.bookcode!,
        bookName: book.custom_title || book.title || book.bookcode!,
      };
    }
  }

  return null;
}

export interface HomeworkJsonLike {
  book_name?: string;
  range?: string;
  start_page?: string;
  end_page?: string;
}

/** 숙제 데이터에서 주어진 교재 목록 기준으로 후보(교재+구간) 수집 */
function collectCandidates(
  homeworkJson: HomeworkJsonLike[] | null | undefined,
  homeworkText: string | null | undefined,
  textbooks: TextbookLike[]
): ParsedQuizCandidate[] {
  const candidateMap = new Map<string, ParsedQuizCandidate>();

  const addCandidate = (bookcode: string, bookName: string, ranges: ParsedPageRange[]) => {
    const existing = candidateMap.get(bookcode);
    if (!existing) {
      candidateMap.set(bookcode, { bookcode, bookName, ranges: [...ranges] });
      return;
    }
    const seen = new Set(existing.ranges.map((r) => `${r.startPage}-${r.endPage}`));
    ranges.forEach((r) => {
      const k = `${r.startPage}-${r.endPage}`;
      if (!seen.has(k)) {
        seen.add(k);
        existing.ranges.push(r);
      }
    });
  };

  if (Array.isArray(homeworkJson) && homeworkJson.length > 0) {
    for (const item of homeworkJson) {
      if (!item?.book_name) continue;
      const matched = findTextbookMatch(item.book_name, textbooks);
      if (!matched) continue;
      const explicitRange =
        item.start_page && item.end_page
          ? `${item.start_page}~${item.end_page}`
          : item.start_page || '';
      const ranges = extractPageRangesFromText(item.range || explicitRange);
      addCandidate(matched.bookcode, matched.bookName, ranges);
    }
  }

  if (candidateMap.size === 0 && homeworkText && homeworkText.trim()) {
    const firstBlock = homeworkText.trim().split(/\n\s*\n/)[0] || '';
    const lines = firstBlock
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !/^\d{2}\.\d{2}\([월화수목금토일]\)/.test(l));

    for (const line of lines) {
      const matched = findTextbookMatch(line, textbooks);
      if (matched) {
        const rangePart = line
          .replace(new RegExp(matched.bookName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), ' ')
          .trim();
        const ranges = extractPageRangesFromText(rangePart);
        addCandidate(matched.bookcode, matched.bookName, ranges);
      }
    }
  }

  return Array.from(candidateMap.values());
}

/**
 * 세션의 homework_json / homework_text에서 퀴즈 생성 가능 여부를 판정한다.
 * - ready === true: 오답노트 등록 교재 1권 + 단일 페이지 구간이 명확 (1클릭 즉시 생성 가능)
 * - ready === false: 오답노트 미등록 교재, 교재/페이지 누락, 복수 교재/복수 구간 등 (모달에서 보완)
 */
export function parseQuizReadiness(params: {
  homeworkJson?: HomeworkJsonLike[] | null;
  homeworkText?: string | null;
  masterTextbooks: TextbookLike[];
}): QuizReadinessResult {
  const { homeworkJson, homeworkText, masterTextbooks } = params;
  const { books: eligibleBooks, isFilteredByHn } = filterQuizEligibleTextbooks(masterTextbooks);
  const candidates = collectCandidates(homeworkJson, homeworkText, eligibleBooks);
  const textRanges = extractPageRangesFromText(homeworkText);

  if (candidates.length === 0) {
    if (isFilteredByHn) {
      const allMatched = collectCandidates(homeworkJson, homeworkText, masterTextbooks);
      if (allMatched.length > 0) {
        return {
          ready: false,
          reason: '오답노트 미등록 교재 (다른 교재 선택 필요)',
          candidates: [],
        };
      }
    }
    return {
      ready: false,
      reason: textRanges.length > 0 ? '교재 미인식 (교재 선택 필요)' : '교재 및 페이지 정보 필요',
      candidates: [],
    };
  }

  if (candidates.length > 1) {
    return {
      ready: false,
      reason: isFilteredByHn
        ? `오답노트 교재 ${candidates.length}권 중 선택 필요`
        : `교재 ${candidates.length}권 중 선택 필요`,
      bookcode: candidates[0].bookcode,
      bookName: candidates[0].bookName,
      startPage: candidates[0].ranges[0]?.startPage,
      endPage: candidates[0].ranges[0]?.endPage,
      candidates,
    };
  }

  const single = candidates[0];
  if (single.ranges.length === 0) {
    return {
      ready: false,
      reason: '페이지 범위 필요',
      bookcode: single.bookcode,
      bookName: single.bookName,
      candidates,
    };
  }

  if (single.ranges.length > 1) {
    return {
      ready: false,
      reason: `구간 ${single.ranges.length}개 중 선택 필요`,
      bookcode: single.bookcode,
      bookName: single.bookName,
      startPage: single.ranges[0].startPage,
      endPage: single.ranges[0].endPage,
      candidates,
    };
  }

  return {
    ready: true,
    bookcode: single.bookcode,
    bookName: single.bookName,
    startPage: single.ranges[0].startPage,
    endPage: single.ranges[0].endPage,
    candidates,
  };
}
