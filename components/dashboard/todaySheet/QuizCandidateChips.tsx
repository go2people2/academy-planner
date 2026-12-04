'use client';

import React from 'react';
import { Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import { ParsedQuizCandidate } from '@/lib/quizRequestParser';
import { QuizRequestItemStatus, QuizRequestUiStatus } from './hooks/useQuizRequest';

interface QuizCandidateChipsProps {
  candidates: ParsedQuizCandidate[];
  selection: { bookcode: string; startPage: string; endPage: string };
  itemStatuses: Record<string, QuizRequestItemStatus>;
  onSelect: (bookcode: string, startPage?: string, endPage?: string) => void;
  isLight?: boolean;
}

function renderStatusIcon(status?: QuizRequestUiStatus) {
  if (!status || status === 'idle') return null;
  if (status === 'submitting' || status === 'pending' || status === 'processing') {
    return <Loader2 size={10} className="animate-spin text-blue-500 shrink-0" />;
  }
  if (status === 'completed') {
    return <CheckCircle2 size={10} className="text-emerald-500 shrink-0" />;
  }
  return <AlertCircle size={10} className="text-red-500 shrink-0" />;
}

export function QuizCandidateChips({
  candidates,
  selection,
  itemStatuses,
  onSelect,
  isLight = false,
}: QuizCandidateChipsProps) {
  if (candidates.length === 0) return null;

  const idleChipCls = isLight
    ? 'bg-white border-gray-300 text-gray-700 hover:bg-gray-50'
    : 'bg-gray-800 border-gray-700 text-gray-200 hover:bg-gray-700';

  return (
    <div className="space-y-1">
      <div className="text-[11px] font-medium text-gray-500">
        감지된 오답노트 범위 (칩 클릭 후 이어서 요청 가능)
      </div>
      <div className="flex flex-wrap gap-1.5">
        {candidates.flatMap((c) =>
          c.ranges.length > 0
            ? c.ranges.map((r) => {
                const chipKey = `${c.bookcode}-${r.startPage}-${r.endPage}`;
                const chipStatus = itemStatuses[chipKey]?.status;
                const isSelected =
                  selection.bookcode === c.bookcode &&
                  selection.startPage === String(r.startPage) &&
                  selection.endPage === String(r.endPage);
                return (
                  <button
                    key={chipKey}
                    type="button"
                    onClick={() => onSelect(c.bookcode, String(r.startPage), String(r.endPage))}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] ${
                      isSelected
                        ? 'bg-emerald-500/15 border-emerald-500 text-emerald-600 font-semibold'
                        : idleChipCls
                    }`}
                  >
                    <span>{c.bookName} {r.label}</span>
                    {renderStatusIcon(chipStatus)}
                  </button>
                );
              })
            : [
                <button
                  key={c.bookcode}
                  type="button"
                  onClick={() => onSelect(c.bookcode)}
                  className={`px-2 py-1 rounded border text-[11px] ${
                    selection.bookcode === c.bookcode
                      ? 'bg-emerald-500/15 border-emerald-500 text-emerald-600 font-semibold'
                      : idleChipCls
                  }`}
                >
                  {c.bookName}
                </button>,
              ]
        )}
      </div>
    </div>
  );
}

export function QuizRequestStatusList({
  items,
}: {
  items: QuizRequestItemStatus[];
}) {
  if (items.length === 0) return null;

  return (
    <div className="space-y-1.5">
      {items.map((item) => {
        const busy =
          item.status === 'submitting' ||
          item.status === 'pending' ||
          item.status === 'processing';
        const tone =
          item.status === 'completed'
            ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-600'
            : busy
              ? 'bg-blue-500/10 border-blue-500/40 text-blue-600'
              : 'bg-red-500/10 border-red-500/40 text-red-600';
        return (
          <div key={item.key} className={`flex items-start gap-2 p-2 rounded-md text-[11px] border ${tone}`}>
            {busy && <Loader2 size={13} className="animate-spin shrink-0 mt-0.5" />}
            {item.status === 'completed' && <CheckCircle2 size={13} className="shrink-0 mt-0.5" />}
            {!busy && item.status !== 'completed' && <AlertCircle size={13} className="shrink-0 mt-0.5" />}
            <div className="min-w-0 flex-1">
              <div className="font-semibold truncate">{item.label}</div>
              <div>{item.message}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
