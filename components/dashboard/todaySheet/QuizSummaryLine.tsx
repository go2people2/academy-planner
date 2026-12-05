'use client';

import React from 'react';

interface QuizSummaryLineProps {
  studentName: string;
  bookLabel: string;
  pageRange: { start: string; end: string };
  problemCount: number;
  options?: {
    chapterNames?: string[];
    isLight?: boolean;
  };
}

export function QuizSummaryLine({
  studentName,
  bookLabel,
  pageRange,
  problemCount,
  options,
}: QuizSummaryLineProps) {
  const isLight = options?.isLight ?? false;
  const chapterNames = options?.chapterNames || [];

  const parsedStart = parseInt(pageRange.start, 10);
  const parsedEnd = parseInt(pageRange.end, 10);
  const hasBook = Boolean(bookLabel.trim());
  const hasValidPages =
    Number.isInteger(parsedStart) &&
    Number.isInteger(parsedEnd) &&
    parsedStart >= 1 &&
    parsedEnd >= parsedStart;
  const hasValidCount = Number.isInteger(problemCount) && problemCount >= 1 && problemCount <= 30;

  const pageLabel = hasValidPages
    ? `p.${parsedStart}~${parsedEnd}`
    : !pageRange.start.trim() || !pageRange.end.trim()
      ? '페이지 미입력'
      : '페이지 범위 확인';

  const chapterSummary =
    chapterNames.length === 1
      ? chapterNames[0]
      : chapterNames.length > 1
        ? `${chapterNames[0]} 외 ${chapterNames.length - 1}개`
        : '';
  const chapterTooltip = chapterNames.join(' / ');

  const sepCls = isLight ? 'text-gray-300 mx-1.5' : 'text-gray-600 mx-1.5';
  const missingCls = isLight ? 'text-red-600 font-semibold' : 'text-red-400 font-semibold';
  const boxCls =
    hasBook && hasValidPages && hasValidCount
      ? isLight
        ? 'bg-emerald-50/70 border-emerald-200 text-gray-900'
        : 'bg-emerald-500/10 border-emerald-500/30 text-gray-100'
      : isLight
        ? 'bg-red-50/50 border-red-200 text-gray-900'
        : 'bg-red-500/10 border-red-500/30 text-gray-100';

  return (
    <div className={`rounded-lg border px-3.5 py-3 space-y-1 ${boxCls}`}>
      <div className="text-[14px] font-semibold leading-snug flex flex-wrap items-center">
        <span>{studentName}</span>
        <span className={sepCls}>·</span>
        <span className={hasBook ? '' : missingCls}>{hasBook ? bookLabel : '교재 미선택'}</span>
        <span className={sepCls}>·</span>
        <span className={hasValidPages ? '' : missingCls}>{pageLabel}</span>
        <span className={sepCls}>·</span>
        <span className={hasValidCount ? '' : missingCls}>
          {hasValidCount ? `${problemCount}문항` : '문항 수 미입력'}
        </span>
      </div>

      {chapterSummary && (
        <div
          title={chapterTooltip}
          className={`text-[11.5px] truncate ${isLight ? 'text-gray-600' : 'text-gray-300'}`}
        >
          단원: {chapterSummary}
        </div>
      )}
    </div>
  );
}
