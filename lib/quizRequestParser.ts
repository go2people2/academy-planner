import { BOOKCODE_REGEX } from './quizConstants';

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
}

const DEFAULT_QUIZ_COUNT = 8;
const QUIZ_COUNT_STORAGE_PREFIX = 'ams_quiz_default_count_';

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

  // 3) raw 자체가 유효 bookcode 형식이면 그대로 허용
  if (BOOKCODE_REGEX.test(cleaned)) {
    return { bookcode: cleaned, bookName: cleaned };
  }

  return null;
}

/**
 * 세션의 homework_json / homework_text에서 퀴즈 생성 가능 여부를 판정한다.
 * - ready === true: 교재 1권 + 단일 페이지 구간이 명확 (1클릭 즉시 생성 가능)
 * - ready === false: 교재 누락, 페이지 누락, 복수 교재/복수 구간 등 (모달에서 보완)
 */
export function parseQuizReadiness(params: {
  homeworkJson?: Array<{ book_name?: string; range?: string }> | null;
  homeworkText?: string | null;
  masterTextbooks: TextbookLike[];
}): QuizReadinessResult {
  const { homeworkJson, homeworkText, masterTextbooks } = params;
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

  // 1) 구조화된 homework_json 우선 파싱
  if (Array.isArray(homeworkJson) && homeworkJson.length > 0) {
    for (const item of homeworkJson) {
      if (!item?.book_name) continue;
      const matched = findTextbookMatch(item.book_name, masterTextbooks);
      if (!matched) continue;
      const ranges = extractPageRangesFromText(item.range || '');
      addCandidate(matched.bookcode, matched.bookName, ranges);
    }
  }

  // 2) json에서 못 찾았으면 homework_text 줄 단위 파싱 (최근 1번째 블록 우선)
  if (candidateMap.size === 0 && homeworkText && homeworkText.trim()) {
    const firstBlock = homeworkText.trim().split(/\n\s*\n/)[0] || '';
    const lines = firstBlock
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !/^\d{2}\.\d{2}\([월화수목금토일]\)/.test(l));

    for (const line of lines) {
      const matched = findTextbookMatch(line, masterTextbooks);
      if (matched) {
        const rangePart = line
          .replace(new RegExp(matched.bookName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), ' ')
          .trim();
        const ranges = extractPageRangesFromText(rangePart);
        addCandidate(matched.bookcode, matched.bookName, ranges);
      }
    }
  }

  const candidates = Array.from(candidateMap.values());
  const textRanges = extractPageRangesFromText(homeworkText);

  if (candidates.length === 0) {
    return {
      ready: false,
      reason: textRanges.length > 0 ? '교재 미인식 (교재 선택 필요)' : '교재 및 페이지 정보 필요',
      candidates: [],
    };
  }

  if (candidates.length > 1) {
    return {
      ready: false,
      reason: `교재 ${candidates.length}권 중 선택 필요`,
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
