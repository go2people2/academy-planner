import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin, authenticateDeviceRequest } from '../../wrong-answers/authHelper';

/**
 * 💡 POST /api/app/v1/catalog/sync
 * 호크마노트 v3 교재 카탈로그 동기화 RPC 프록시 (sync_problem_catalog_v3)
 */
export async function POST(req: NextRequest) {
  try {
    // 1. 기기 토큰 검증 및 academy_id 추출 (학원 격리 보장)
    const auth = await authenticateDeviceRequest(req);
    if (!auth.success) return auth.response;
    const academyId = auth.academyId;

    // 2. 요청 Body 파싱 및 유효성 검증
    let body: any = {};
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { success: false, error: '유효한 JSON 요청 본문이 필요합니다.' },
        { status: 400 }
      );
    }

    const { mode, target_bookcodes, rows, active_bookcodes } = body || {};

    const normalizedMode: 'default' | 'upsert' | 'prune' | 'invalid' =
      mode === undefined || mode === null || mode === ''
        ? 'default'
        : mode === 'upsert' || mode === 'prune'
        ? mode
        : 'invalid';

    if (normalizedMode === 'invalid') {
      return NextResponse.json(
        { success: false, error: '지원하지 않는 mode입니다. ("upsert" 또는 "prune")' },
        { status: 400 }
      );
    }

    // 3-A. prune 모드: active_bookcodes에 없는 해당 학원 교재만 삭제
    if (normalizedMode === 'prune') {
      if (!Array.isArray(active_bookcodes)) {
        return NextResponse.json(
          { success: false, error: 'active_bookcodes는 비어 있지 않은 배열이어야 합니다.' },
          { status: 400 }
        );
      }

      const cleanActiveBookcodes = Array.from(
        new Set(
          active_bookcodes
            .filter((code: unknown): code is string => typeof code === 'string' && code.trim().length > 0)
            .map((code) => code.trim())
        )
      );

      if (cleanActiveBookcodes.length === 0) {
        return NextResponse.json(
          { success: false, error: 'active_bookcodes는 최소 1개 이상의 유효한 bookcode가 필요합니다.' },
          { status: 400 }
        );
      }

      // 해당 학원(auth.academyId)의 기존 bookcode 조회 (페이지네이션으로 전체 조회)
      const existingBookcodes = new Set<string>();
      const PAGE_SIZE = 1000;
      let from = 0;
      while (true) {
        const { data: existingRows, error: fetchErr } = await supabaseAdmin
          .from('problem_catalog_v3')
          .select('bookcode')
          .eq('academy_id', academyId)
          .range(from, from + PAGE_SIZE - 1);

        if (fetchErr) {
          console.error('Failed to fetch existing catalog bookcodes for prune:', fetchErr);
          return NextResponse.json(
            { success: false, error: '카탈로그 정리 대상 조회 중 오류가 발생했습니다.' },
            { status: 500 }
          );
        }

        if (!existingRows || existingRows.length === 0) break;
        for (const r of existingRows) {
          if (r.bookcode) existingBookcodes.add(r.bookcode);
        }
        if (existingRows.length < PAGE_SIZE) break;
        from += PAGE_SIZE;
      }

      const activeSet = new Set(cleanActiveBookcodes);
      const bookcodesToDelete = Array.from(existingBookcodes).filter((code) => !activeSet.has(code));

      const DELETE_CHUNK_SIZE = 100;
      for (let i = 0; i < bookcodesToDelete.length; i += DELETE_CHUNK_SIZE) {
        const chunk = bookcodesToDelete.slice(i, i + DELETE_CHUNK_SIZE);
        const { error: deleteErr } = await supabaseAdmin
          .from('problem_catalog_v3')
          .delete()
          .eq('academy_id', academyId)
          .in('bookcode', chunk);

        if (deleteErr) {
          console.error('Failed to prune problem_catalog_v3:', deleteErr);
          return NextResponse.json(
            { success: false, error: deleteErr.message || '카탈로그 정리(prune) 중 오류가 발생했습니다.' },
            { status: 500 }
          );
        }
      }

      return NextResponse.json({
        success: true,
        mode: 'prune',
        deleted_book_count: bookcodesToDelete.length,
        deleted_bookcodes: bookcodesToDelete,
      });
    }

    // 3-B. default / upsert 모드: target_bookcodes 범위만 교체 (기존 RPC 그대로 호출)
    if (!Array.isArray(target_bookcodes) || target_bookcodes.length === 0) {
      return NextResponse.json(
        { success: false, error: 'target_bookcodes는 비어 있지 않은 배열이어야 합니다.' },
        { status: 400 }
      );
    }

    if (!Array.isArray(rows)) {
      return NextResponse.json(
        { success: false, error: 'rows는 배열이어야 합니다.' },
        { status: 400 }
      );
    }

    // Supabase RPC 실행 (토큰에서 추출한 academyId 강제 주입)
    const { data, error } = await supabaseAdmin.rpc('sync_problem_catalog_v3', {
      p_academy_id: academyId,
      p_target_bookcodes: target_bookcodes,
      p_rows: rows,
    });

    if (error) {
      console.error('Failed to execute sync_problem_catalog_v3 RPC:', error);
      return NextResponse.json(
        { success: false, error: error.message || '카탈로그 동기화 RPC 실행 중 오류가 발생했습니다.' },
        { status: 500 }
      );
    }

    return NextResponse.json(
      normalizedMode === 'upsert'
        ? { success: true, mode: 'upsert', result: data }
        : { success: true, result: data }
    );
  } catch (err: any) {
    console.error('Exception in catalog sync route:', err);
    return NextResponse.json(
      { success: false, error: '서버 내부 오류가 발생했습니다.' },
      { status: 500 }
    );
  }
}
