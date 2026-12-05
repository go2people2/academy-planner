import { NextRequest, NextResponse } from 'next/server';
import { BOOKCODE_REGEX, createQuizAdminClient } from '@/lib/server/quizRequestsHelper';
import { CatalogChapterMeta, CatalogProblemMeta } from '@/lib/quizCatalogFilter';

const supabaseAdmin = createQuizAdminClient();

interface CatalogRow {
  academy_id?: string | null;
  chapter_code?: string | null;
  chapter_name?: string | null;
  chapter_order?: number | null;
  problems_v3?: Array<{
    page?: number | string | null;
    section_name?: string | null;
  }> | null;
}

async function authenticateTeacher(req: NextRequest) {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { ok: false as const, status: 401, error: '인증 토큰이 누락되었습니다.' };
  }
  const token = authHeader.substring(7).trim();
  const { data: { user }, error: authErr } = await supabaseAdmin.auth.getUser(token);
  if (authErr || !user) {
    return { ok: false as const, status: 401, error: '유효하지 않거나 만료된 로그인 세션입니다.' };
  }
  const { data: teacher, error: tErr } = await supabaseAdmin
    .from('ams_teachers')
    .select('id, academy_id, is_deleted')
    .eq('user_id', user.id)
    .maybeSingle();

  if (tErr || !teacher || teacher.is_deleted || !teacher.academy_id) {
    return { ok: false as const, status: 403, error: '활성 교사 계정을 확인할 수 없습니다.' };
  }
  return { ok: true as const, academyId: teacher.academy_id as string };
}

/**
 * GET /api/quiz-requests/catalog?bookcode=...(&start_page=...&end_page=...)
 * problem_catalog_v3에서 단원 목록(chapters)과 (페이지 범위 지정 시) 범위 내 문항(problems)을 반환한다.
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await authenticateTeacher(req);
    if (!auth.ok) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const sp = req.nextUrl.searchParams;
    const bookcode = (sp.get('bookcode') || '').trim();
    const rawStart = sp.get('start_page');
    const rawEnd = sp.get('end_page');
    const startPage = rawStart ? Number(rawStart) : NaN;
    const endPage = rawEnd ? Number(rawEnd) : NaN;
    const hasPageRange =
      Number.isInteger(startPage) && Number.isInteger(endPage) && startPage >= 1 && endPage >= startPage;

    if (!BOOKCODE_REGEX.test(bookcode)) {
      return NextResponse.json({ success: false, error: '유효한 bookcode가 필요합니다.' }, { status: 400 });
    }

    const selectCols = 'academy_id, chapter_code, chapter_name, chapter_order, problems_v3';

    // 1) 본인 학원 카탈로그 우선 조회
    const { data: ownRows, error } = await supabaseAdmin
      .from('problem_catalog_v3')
      .select(selectCols)
      .eq('bookcode', bookcode)
      .eq('academy_id', auth.academyId)
      .order('chapter_order', { ascending: true });

    if (error) {
      console.error('[quiz-catalog] query error:', error.code || 'unknown');
      return NextResponse.json({ success: false, error: '카탈로그 조회 중 오류가 발생했습니다.' }, { status: 500 });
    }

    let rows: CatalogRow[] = (ownRows || []) as CatalogRow[];

    // 2) 본인 학원 행이 없으면 공용 카탈로그 폴백 (중복 방지를 위해 첫 academy_id 스코프만 사용)
    if (rows.length === 0) {
      const fallback = await supabaseAdmin
        .from('problem_catalog_v3')
        .select(selectCols)
        .eq('bookcode', bookcode)
        .order('chapter_order', { ascending: true });

      if (fallback.error) {
        console.error('[quiz-catalog] fallback error:', fallback.error.code || 'unknown');
        return NextResponse.json({ success: false, error: '카탈로그 조회 중 오류가 발생했습니다.' }, { status: 500 });
      }
      const allFallback = (fallback.data || []) as CatalogRow[];
      const firstScope = allFallback[0]?.academy_id ?? null;
      rows = allFallback.filter((r) => (r.academy_id ?? null) === firstScope);
    }

    const chapters: CatalogChapterMeta[] = [];
    const problems: CatalogProblemMeta[] = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const list = Array.isArray(row.problems_v3) ? row.problems_v3 : [];
      let minPage = Infinity;
      let maxPage = -Infinity;
      let validCount = 0;

      for (const item of list) {
        const pageNum = Number(item?.page);
        if (!Number.isInteger(pageNum) || pageNum < 1) continue;
        validCount += 1;
        if (pageNum < minPage) minPage = pageNum;
        if (pageNum > maxPage) maxPage = pageNum;

        if (hasPageRange && pageNum >= startPage && pageNum <= endPage) {
          problems.push({
            page: pageNum,
            section_name: typeof item?.section_name === 'string' ? item.section_name.trim() : '',
          });
        }
      }

      if (validCount > 0 && Number.isFinite(minPage) && Number.isFinite(maxPage)) {
        chapters.push({
          chapter_code: (row.chapter_code || `ch_${i + 1}`).trim(),
          chapter_name: (row.chapter_name || `단원 ${i + 1}`).trim(),
          start_page: minPage,
          end_page: maxPage,
          problem_count: validCount,
        });
      }
    }

    return NextResponse.json({
      success: true,
      hasCatalog: rows.length > 0,
      chapters,
      problems,
    });
  } catch (err) {
    console.error('[quiz-catalog] Fatal:', err instanceof Error ? err.message : 'unknown');
    return NextResponse.json({ success: false, error: '서버 내부 오류가 발생했습니다.' }, { status: 500 });
  }
}
