export const DUPLICATE_LOGIN_ID_MESSAGE =
  '이미 사용 중인 아이디입니다. 다른 아이디를 입력해 주세요.';

/** 선생님/원장 login_id를 비교·저장·Auth 이메일 생성 전에 일관되게 정규화 */
export function normalizeTeacherLoginId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase();
}

/** Postgres ILIKE 패턴에서 %, _, \ 와일드카드를 리터럴 문자로 이스케이프 */
export function escapeIlikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/** Supabase Auth의 중복 이메일(already registered) 오류 여부 판별 */
export function isAuthDuplicateEmailError(err: { message?: string; code?: string } | null | undefined): boolean {
  if (!err) return false;
  const msg = (err.message || '').toLowerCase();
  const code = (err.code || '').toLowerCase();
  return (
    code === 'email_exists' ||
    code === 'user_already_exists' ||
    msg.includes('already been registered') ||
    msg.includes('already registered') ||
    msg.includes('already exists')
  );
}
