'use client';

import React from 'react';
import { Check, Loader2, AlertTriangle } from 'lucide-react';
import { QuizPoolSummary } from '@/lib/quizCatalogFilter';

interface QuizSectionFilterProps {
  summary: QuizPoolSummary;
  disabledSections: string[];
  onToggleSection: (sectionName: string) => void;
  options: {
    isLoading: boolean;
    hasCatalog: boolean;
    problemCount: number;
    onResetSections: () => void;
    isLight?: boolean;
  };
}

export function QuizSectionFilter({
  summary,
  disabledSections,
  onToggleSection,
  options,
}: QuizSectionFilterProps) {
  const { isLoading, hasCatalog, problemCount, onResetSections, isLight = false } = options;

  if (isLoading) {
    return (
      <div className={`flex items-center gap-1.5 text-[11px] ${isLight ? 'text-gray-500' : 'text-gray-400'}`}>
        <Loader2 size={11} className="animate-spin" />
        <span>해당 범위 문항 수 확인 중...</span>
      </div>
    );
  }

  if (!hasCatalog) return null;

  const disabledSet = new Set(disabledSections);
  const isFiltered = summary.isSectionFiltered || summary.isPageExcluded;
  const isEmpty = summary.remainingCount === 0;
  const isShort = !isEmpty && summary.remainingCount < problemCount;

  const statusTone = isEmpty
    ? isLight
      ? 'bg-red-50 border-red-200 text-red-700'
      : 'bg-red-500/10 border-red-500/30 text-red-300'
    : isShort
      ? isLight
        ? 'bg-amber-50 border-amber-200 text-amber-800'
        : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
      : isLight
        ? 'bg-gray-50 border-gray-200 text-gray-700'
        : 'bg-gray-900/70 border-gray-700 text-gray-200';

  return (
    <div className={`rounded-lg border p-2.5 space-y-2 text-[11px] ${statusTone}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-medium">
          {(isEmpty || isShort) && <AlertTriangle size={12} className="shrink-0" />}
          {summary.totalInRange === 0 ? (
            <span>해당 페이지 범위에 등록된 문항이 없습니다.</span>
          ) : isEmpty ? (
            <span>
              해당 페이지 {summary.totalInRange}문항 중 남은 문항이 없습니다.
            </span>
          ) : isShort ? (
            <span>
              해당 페이지 {summary.totalInRange}문항
              {isFiltered ? ` 중 ${summary.remainingCount}문항 남음` : ''} → 최대 {summary.remainingCount}문항 출제
            </span>
          ) : isFiltered ? (
            <span>
              해당 페이지 {summary.totalInRange}문항 중 <strong>{summary.remainingCount}문항</strong> 남음 → <strong>{summary.effectiveDrawCount}문항</strong> 출제
            </span>
          ) : (
            <span>
              해당 페이지 <strong>{summary.totalInRange}문항</strong> → <strong>{summary.effectiveDrawCount}문항</strong> 출제
            </span>
          )}
        </div>

        {summary.isSectionFiltered && (
          <button
            type="button"
            onClick={onResetSections}
            className="text-[10.5px] underline opacity-80 hover:opacity-100 shrink-0"
          >
            전체 선택
          </button>
        )}
      </div>

      {summary.sections.length > 0 &&
        !(summary.sections.length === 1 && summary.sections[0].name === '기타') && (
        <div className="flex flex-wrap gap-1.5">
          {summary.sections.map((sec) => {
            const isActive = !disabledSet.has(sec.name);
            const countText =
              sec.afterExcludeCount !== sec.totalCount
                ? `${sec.afterExcludeCount}/${sec.totalCount}`
                : `${sec.totalCount}`;
            return (
              <button
                key={sec.name}
                type="button"
                onClick={() => onToggleSection(sec.name)}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10.5px] transition-colors ${
                  isActive
                    ? isLight
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-800 font-medium'
                      : 'bg-emerald-500/20 border-emerald-500/40 text-emerald-200 font-medium'
                    : isLight
                      ? 'bg-white border-gray-200 text-gray-400 line-through'
                      : 'bg-gray-800/60 border-gray-700 text-gray-500 line-through'
                }`}
              >
                {isActive && <Check size={10} className="shrink-0" />}
                <span>{sec.name}</span>
                <span className="opacity-75">({countText})</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
