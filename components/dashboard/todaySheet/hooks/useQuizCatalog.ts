'use client';

import { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { CatalogChapterMeta, CatalogProblemMeta } from '@/lib/quizCatalogFilter';

interface CatalogFetchResult {
  queryKey: string;
  bookcode: string;
  hasCatalog: boolean;
  chapters: CatalogChapterMeta[];
  problems: CatalogProblemMeta[];
}

export function useQuizCatalog(
  bookcode: string,
  startPage: string,
  endPage: string
) {
  const parsedStart = parseInt(startPage, 10);
  const parsedEnd = parseInt(endPage, 10);
  const isValidRange =
    Boolean(bookcode) &&
    Number.isInteger(parsedStart) &&
    Number.isInteger(parsedEnd) &&
    parsedStart >= 1 &&
    parsedEnd >= parsedStart;

  const queryKey = bookcode
    ? isValidRange
      ? `${bookcode}:${parsedStart}-${parsedEnd}`
      : `${bookcode}:chapters`
    : '';

  const [result, setResult] = useState<CatalogFetchResult | null>(null);

  useEffect(() => {
    if (!queryKey || !bookcode) return;

    let cancelled = false;
    const controller = new AbortController();

    const load = async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const token = data?.session?.access_token;
        if (!token || cancelled) return;

        const qs = new URLSearchParams({ bookcode });
        if (isValidRange) {
          qs.set('start_page', String(parsedStart));
          qs.set('end_page', String(parsedEnd));
        }

        const res = await fetch(`/api/quiz-requests/catalog?${qs.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (!res.ok || cancelled) return;
        const json = await res.json();
        if (cancelled) return;
        setResult({
          queryKey,
          bookcode,
          hasCatalog: Boolean(json?.hasCatalog),
          chapters: Array.isArray(json?.chapters) ? json.chapters : [],
          problems: Array.isArray(json?.problems) ? json.problems : [],
        });
      } catch {
        // 취소 또는 일시적 네트워크 오류 무시
      }
    };

    void load();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [queryKey, bookcode, isValidRange, parsedStart, parsedEnd]);

  const isSameBook = Boolean(bookcode && result?.bookcode === bookcode);
  const isExactRange = Boolean(isValidRange && result?.queryKey === queryKey);

  return {
    isLoadingChapters: Boolean(bookcode && !isSameBook),
    isLoadingRange: Boolean(isValidRange && !isExactRange),
    hasCatalog: isSameBook ? Boolean(result?.hasCatalog) : false,
    hasRangeData: isExactRange && Boolean(result?.hasCatalog),
    chapters: isSameBook ? result?.chapters || [] : [],
    problems: isExactRange ? result?.problems || [] : [],
  };
}
