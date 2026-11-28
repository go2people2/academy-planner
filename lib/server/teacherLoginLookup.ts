import { SupabaseClient } from '@supabase/supabase-js';
import { escapeIlikePattern, normalizeTeacherLoginId } from '@/lib/teacherIdPolicy';

export interface TeacherLoginRecord {
  id: string;
  academy_id: string;
  name: string;
  login_id: string;
  role: string;
  is_deleted: boolean | null;
}

const CHUNK_SIZE = 1000;

/**
 * DB 유니크 인덱스 LOWER(TRIM(login_id))와 동일한 기준으로 전역 교사 레코드를 단건 조회한다.
 * 1단계: 와일드카드 이스케이프된 정확 일치(ilike, 앞뒤 % 없음)를 먼저 조회해 1000행 제한 영향을 원천 차단한다.
 * 2단계: 앞뒤 공백이 포함된 과거 비정규화 레코드 대비, 부분 일치 후보를 1000행씩 페이지네이션 순회하며
 *        normalizeTeacherLoginId 완전 일치 항목을 끝까지 탐색한다.
 */
export async function findTeacherByNormalizedLoginId(
  supabaseAdmin: SupabaseClient,
  rawLoginId: string
): Promise<{ data: TeacherLoginRecord | null; error: { code?: string } | null }> {
  const cleanLoginId = normalizeTeacherLoginId(rawLoginId);
  if (!cleanLoginId) {
    return { data: null, error: null };
  }

  const escapedExact = escapeIlikePattern(cleanLoginId);

  // 1단계: 공백 없는 대소문자 변형 정확 일치 우선 조회 (최대 1건 수준, 1000행 잘림 없음)
  const { data: exactRows, error: exactErr } = await supabaseAdmin
    .from('ams_teachers')
    .select('id, academy_id, name, login_id, role, is_deleted')
    .ilike('login_id', escapedExact);

  if (exactErr) {
    return { data: null, error: { code: exactErr.code } };
  }

  const exactMatched =
    (exactRows || []).find(
      (row: TeacherLoginRecord) => normalizeTeacherLoginId(row.login_id) === cleanLoginId
    ) || null;

  if (exactMatched) {
    return { data: exactMatched, error: null };
  }

  // 2단계: 앞뒤 공백이 포함된 비정규화 레코드 탐지 (1000행 제한 누락 방지 페이지네이션)
  const escapedContains = `%${escapedExact}%`;
  let from = 0;

  while (true) {
    const { data: chunk, error: chunkErr } = await supabaseAdmin
      .from('ams_teachers')
      .select('id, academy_id, name, login_id, role, is_deleted')
      .ilike('login_id', escapedContains)
      .order('id', { ascending: true })
      .range(from, from + CHUNK_SIZE - 1);

    if (chunkErr) {
      return { data: null, error: { code: chunkErr.code } };
    }

    if (!chunk || chunk.length === 0) {
      return { data: null, error: null };
    }

    const matched =
      chunk.find(
        (row: TeacherLoginRecord) => normalizeTeacherLoginId(row.login_id) === cleanLoginId
      ) || null;

    if (matched) {
      return { data: matched, error: null };
    }

    if (chunk.length < CHUNK_SIZE) {
      return { data: null, error: null };
    }

    from += CHUNK_SIZE;
  }
}
