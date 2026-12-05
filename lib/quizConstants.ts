export const BOOKCODE_REGEX = /^[a-zA-Z0-9._-]{2,100}$/;
export const QUIZ_DUPLICATE_GUARD_MS = 10 * 1000; // 10초 중복 연타 방지
export const QUIZ_POLL_INTERVAL_MS = 1500; // 1.5초 상태 조회 간격
export const QUIZ_POLL_TIMEOUT_MS = 30 * 1000; // 30초 무응답 타임아웃

// 2차 일괄 퀴즈 전송 제어 상수
export const QUIZ_BATCH_MAX_STUDENTS = 20; // 1회 최대 일괄 요청 학생 수
export const QUIZ_BATCH_DISPATCH_MODE: 'sequential_wait' | 'interval' = 'sequential_wait';
export const QUIZ_BATCH_DISPATCH_INTERVAL_MS = 500; // interval 모드 전환 시 전송 간격 (0.5초)
export const QUIZ_ESTIMATED_PAGES_PER_STUDENT = 2; // 단면 기준 학생당 예상 출력 장수
