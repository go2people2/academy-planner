import { QuizFiltersJson } from '@/lib/quizCatalogFilter';

export const QUIZ_CART_STORAGE_PREFIX = 'ams_quiz_cart_';

export type QuizCartItemStatus =
  | 'pending'
  | 'submitting'
  | 'processing'
  | 'completed'
  | 'failed'
  | 'expired'
  | 'timeout'
  | 'error';

/**
 * localStorage에 저장되는 퀴즈바구니 항목.
 * 개인정보 보호를 위해 학생 이름(studentName)은 절대 저장하지 않고,
 * 렌더링 시 studentId로 현재 메모리 학생 목록에서 조회한다.
 */
export interface QuizCartItem {
  id: string;
  studentId: string;
  courseName?: string;
  movedToHour?: number | null;
  isPureMakeup?: boolean;
  bookcode: string;
  bookName: string;
  startPage: number;
  endPage: number;
  problemCount: number;
  filtersJson?: QuizFiltersJson | null;
  sourceLabel?: string;
  status: QuizCartItemStatus;
  requestId?: string | null;
  errorMessage?: string | null;
  createdAt: string;
}

export function getQuizCartStorageKey(academyId: string, date: string): string {
  return `${QUIZ_CART_STORAGE_PREFIX}${academyId}_${date}`;
}

/** 학생 이름 등 비허용 필드가 localStorage에 섞여 들어가지 않도록 화이트리스트 정제 */
export function sanitizeQuizCartItem(item: QuizCartItem): QuizCartItem {
  return {
    id: String(item.id),
    studentId: String(item.studentId),
    ...(item.courseName ? { courseName: String(item.courseName) } : {}),
    ...(item.movedToHour !== undefined ? { movedToHour: item.movedToHour } : {}),
    ...(item.isPureMakeup !== undefined ? { isPureMakeup: Boolean(item.isPureMakeup) } : {}),
    bookcode: String(item.bookcode),
    bookName: String(item.bookName),
    startPage: Number(item.startPage),
    endPage: Number(item.endPage),
    problemCount: Number(item.problemCount),
    ...(item.filtersJson ? { filtersJson: item.filtersJson } : {}),
    ...(item.sourceLabel ? { sourceLabel: String(item.sourceLabel) } : {}),
    status: item.status || 'pending',
    ...(item.requestId ? { requestId: String(item.requestId) } : {}),
    ...(item.errorMessage ? { errorMessage: String(item.errorMessage) } : {}),
    createdAt: item.createdAt || new Date().toISOString(),
  };
}

export function loadQuizCart(academyId: string, date: string): QuizCartItem[] {
  if (typeof window === 'undefined' || !academyId || !date) return [];
  try {
    const raw = localStorage.getItem(getQuizCartStorageKey(academyId, date));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((it) => it && typeof it === 'object' && it.id && it.studentId && it.bookcode)
      .map((it) => sanitizeQuizCartItem(it as QuizCartItem));
  } catch {
    return [];
  }
}

export function saveQuizCart(academyId: string, date: string, items: QuizCartItem[]): void {
  if (typeof window === 'undefined' || !academyId || !date) return;
  try {
    const key = getQuizCartStorageKey(academyId, date);
    if (items.length === 0) {
      localStorage.removeItem(key);
      return;
    }
    const sanitized = items.map(sanitizeQuizCartItem);
    localStorage.setItem(key, JSON.stringify(sanitized));
  } catch {
    // localStorage 용량 초과 또는 차단 환경 무시
  }
}

/** 로그아웃 시 브라우저의 모든 ams_quiz_cart_* 키를 정리한다. */
export function clearAllQuizCartStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(QUIZ_CART_STORAGE_PREFIX)) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
  } catch {
    // 무시
  }
}
