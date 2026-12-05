'use client';

import { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { CatalogProblemMeta } from '@/lib/quizCatalogFilter';

interface CatalogFetchResult {
  queryKey: string;
  hasCatalog: boolean;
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

  const queryKey = isValidRange ? `${bookcode}:${parsedStart}-${parsedEnd}` : '';
  const [result, setResult] = useState<CatalogFetchResult | null>(null);

  useEffect(() => {
    if (!queryKey) return;

    let cancelled = false;
    const controller = new AbortController();

    const load = async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const token = data?.session?.access_token;
        if (!token || cancelled) return;

        const qs = new URLSearchParams({
          bookcode,
          start_page: String(parsedStart),
          end_page: String(parsedEnd),
        });
        const res = await fetch(`/api/quiz-requests/catalog?${qs.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (!res.ok || cancelled) return;
        const json = await res.json();
        if (cancelled) return;
        setResult({
          queryKey,
          hasCatalog: Boolean(json?.hasCatalog),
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
  }, [queryKey, bookcode, parsedStart, parsedEnd]);

  const isCurrent = Boolean(queryKey && result?.queryKey === queryKey);
  const isLoading = Boolean(queryKey && !isCurrent);

  return {
    isLoading,
    hasCatalog: isCurrent ? Boolean(result?.hasCatalog) : false,
    problems: isCurrent ? result?.problems || [] : [],
  };
}
