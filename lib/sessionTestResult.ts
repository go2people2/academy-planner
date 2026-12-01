export type SessionTestResult = Record<string, unknown>;

export type HomeworkFeedbackGrade = 'gradeA' | 'gradeB' | 'gradeC' | 'gradeD' | 'gradeE' | 'gradeF' | 'none';

/**
 * 💡 TodaySheet 숙제평가(A~F) -> 개별일지 숙제 점수(0~10, null=미표시/N) 중앙 매핑 테이블
 */
export const HOMEWORK_GRADE_TO_SCORE: Record<HomeworkFeedbackGrade, number | null> = {
  gradeA: 10,
  gradeB: 8,
  gradeC: 5,
  gradeD: 3,
  gradeE: 0,
  gradeF: null, // 숙제 미지참 -> 개별일지 'N' 표시
  none: null,   // 평가 해제 -> 개별일지 미표시('-')
};

/**
 * 💡 test_result 문자열을 안전하게 객체로 파싱합니다.
 * 잘못된 JSON, null, 빈 문자열, 배열인 경우 빈 객체({})를 반환합니다.
 */
export function parseSessionTestResult(raw: unknown): SessionTestResult {
  if (typeof raw !== 'string' || !raw.trim().startsWith('{')) {
    return {};
  }
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as SessionTestResult;
    }
  } catch {
    // parse failure fallback
  }
  return {};
}

/**
 * 💡 과제확인 점수가 유효한 0~10 정수인지 판별하는 타입 가드
 */
export function isValidHwEval(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 10;
}

/**
 * 💡 test_result 객체 또는 문자열에서 유효한 hw_eval(0~10 정수)을 추출합니다.
 */
export function getHwEval(raw: unknown): number | undefined {
  if (!raw) return undefined;
  const obj = typeof raw === 'string' ? parseSessionTestResult(raw) : (typeof raw === 'object' && !Array.isArray(raw) ? (raw as SessionTestResult) : {});
  const val = obj.hw_eval;
  return isValidHwEval(val) ? val : undefined;
}

/**
 * 💡 test_result 객체 또는 문자열에서 hw_grade('gradeA'~'gradeF')를 추출합니다.
 */
export function getHwGrade(raw: unknown): string | undefined {
  if (!raw) return undefined;
  const obj = typeof raw === 'string' ? parseSessionTestResult(raw) : (typeof raw === 'object' && !Array.isArray(raw) ? (raw as SessionTestResult) : {});
  return typeof obj.hw_grade === 'string' && obj.hw_grade.trim() ? obj.hw_grade.trim() : undefined;
}

/**
 * 💡 기존 test_result 문자열을 파싱하여 다른 키를 모두 보존한 채 hw_eval만 갱신/삭제하여 JSON 문자열로 반환합니다.
 * - score가 유효한 0~10 정수이면 hw_eval 설정
 * - score가 null이면 hw_eval 키 삭제
 */
export function withHwEval(raw: unknown, score: number | null): string {
  const existing = parseSessionTestResult(raw);
  if (score === null) {
    const { hw_eval, ...rest } = existing;
    return JSON.stringify(rest);
  }
  if (!isValidHwEval(score)) {
    return JSON.stringify(existing);
  }
  return JSON.stringify({
    ...existing,
    hw_eval: score
  });
}

/**
 * 💡 기존 test_result 문자열의 다른 키를 보존한 채 hw_eval과 hw_grade를 함께 갱신/삭제합니다.
 */
export function withHwEvalAndGrade(raw: unknown, score: number | null, grade: string | null): string {
  const existing = parseSessionTestResult(raw);
  const next: SessionTestResult = { ...existing };

  if (score === null) {
    delete next.hw_eval;
  } else if (isValidHwEval(score)) {
    next.hw_eval = score;
  }

  if (grade === null) {
    delete next.hw_grade;
  } else if (grade.trim()) {
    next.hw_grade = grade.trim();
  }

  return JSON.stringify(next);
}

/**
 * 💡 buildMergedTestResult 공용: 기존 test_result 객체에 sessionData의 hw_eval / hw_grade 변경사항을 안전 병합
 * - 키가 명시적으로 null이면 삭제, 유효한 값이면 갱신, 키 자체가 없으면 기존 값 보존
 */
export function applyHwEvalFieldsToTestResult(
  existing: SessionTestResult,
  sessionData: Record<string, unknown>
): SessionTestResult {
  const next: SessionTestResult = { ...existing };

  if ('hw_eval' in sessionData) {
    const incoming = sessionData.hw_eval;
    if (incoming === null) {
      delete next.hw_eval;
    } else if (isValidHwEval(incoming)) {
      next.hw_eval = incoming;
    }
  } else if (!isValidHwEval(next.hw_eval)) {
    delete next.hw_eval;
  }

  if ('hw_grade' in sessionData) {
    const incomingGrade = sessionData.hw_grade;
    if (incomingGrade === null || incomingGrade === '') {
      delete next.hw_grade;
    } else if (typeof incomingGrade === 'string') {
      next.hw_grade = incomingGrade.trim();
    }
  }

  return next;
}
