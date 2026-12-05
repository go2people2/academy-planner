'use client';

import React from 'react';
import { Loader2, CheckCircle2, AlertCircle, Wrench } from 'lucide-react';
import { BatchQuizRowItem } from '@/lib/quizBatchPlanner';
import { BatchRowProgress } from './hooks/useBatchQuizRequest';

interface BatchQuizRowProps {
  item: BatchQuizRowItem;
  state: {
    isChecked: boolean;
    problemCount: number;
    override?: { bookcode: string; bookName: string; startPage: number; endPage: number };
    progress?: BatchRowProgress;
    disabled: boolean;
    isLight?: boolean;
  };
  actions: {
    onToggleCheck: (rowKey: string) => void;
    onPickChip: (
      rowKey: string,
      picked: { bookcode: string; bookName: string; startPage: number; endPage: number }
    ) => void;
    onOpenSingleModal: (item: BatchQuizRowItem) => void;
  };
}

function renderProgressBadge(progress?: BatchRowProgress) {
  if (!progress) return null;
  const { status, message } = progress;
  if (status === 'completed') {
    return (
      <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-emerald-600 shrink-0">
        <CheckCircle2 size={12} />
        <span>{message}</span>
      </span>
    );
  }
  if (status === 'submitting' || status === 'pending' || status === 'processing') {
    return (
      <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-blue-600 shrink-0">
        <Loader2 size={12} className="animate-spin" />
        <span>{message}</span>
      </span>
    );
  }
  if (status === 'queued' || status === 'cancelled' || status === 'skipped_duplicate') {
    return <span className="text-[10.5px] text-gray-400 shrink-0">{message}</span>;
  }
  return (
    <span className="inline-flex items-center gap-1 text-[10.5px] text-red-600 shrink-0 max-w-[200px]" title={message}>
      <AlertCircle size={12} className="shrink-0" />
      <span className="truncate">{message}</span>
    </span>
  );
}

export function BatchQuizRow({ item, state, actions }: BatchQuizRowProps) {
  const { isChecked, problemCount, override, progress, disabled, isLight = false } = state;
  const resolvedBookName = override?.bookName || item.bookName;
  const resolvedStart = override?.startPage ?? item.startPage;
  const resolvedEnd = override?.endPage ?? item.endPage;
  const isSelectable = Boolean(
    !item.isDuplicate && resolvedBookName && resolvedStart && resolvedEnd
  );

  const rowCls = isLight
    ? 'border-gray-200 bg-white hover:bg-gray-50/70'
    : 'border-gray-800 bg-gray-900/50 hover:bg-gray-800/60';

  return (
    <div className={`rounded-lg border px-3 py-2 space-y-1.5 transition-colors ${rowCls}`}>
      <div className="flex items-center justify-between gap-2">
        <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
          <input
            type="checkbox"
            checked={isChecked}
            disabled={disabled || !isSelectable}
            onChange={() => actions.onToggleCheck(item.rowKey)}
            className="rounded border-gray-300 text-emerald-600 focus:ring-emerald-500 disabled:opacity-40"
          />
          <span className="font-semibold text-[12px] shrink-0">{item.studentName}</span>
          {item.courseLabel && (
            <span className={`text-[10px] px-1.5 py-0.5 rounded shrink-0 ${isLight ? 'bg-gray-100 text-gray-600' : 'bg-gray-800 text-gray-300'}`}>
              {item.courseLabel}
            </span>
          )}
          <span className="text-gray-400 shrink-0">·</span>
          {isSelectable ? (
            <span className="text-[11.5px] truncate">
              {resolvedBookName} · p.{resolvedStart}~{resolvedEnd} · {problemCount}문항
            </span>
          ) : (
            <span className={`text-[11px] truncate ${item.isDuplicate ? 'text-gray-400' : isLight ? 'text-amber-700' : 'text-amber-400'}`}>
              {item.reason || '범위 보완 필요'}
            </span>
          )}
        </label>

        <div className="flex items-center gap-1.5 shrink-0">
          {renderProgressBadge(progress)}
          {!item.isDuplicate && (!isSelectable || Boolean(override)) && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => actions.onOpenSingleModal(item)}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10.5px] font-medium disabled:opacity-40 ${
                isLight
                  ? 'bg-gray-50 border-gray-300 text-gray-700 hover:bg-gray-100'
                  : 'bg-gray-800 border-gray-700 text-gray-200 hover:bg-gray-700'
              }`}
            >
              <Wrench size={10} />
              <span>{override ? '수정' : '보완'}</span>
            </button>
          )}
        </div>
      </div>

      {!item.ready && !item.isDuplicate && item.candidates.length > 0 && (
        <div className="pl-6 flex flex-wrap gap-1">
          {item.candidates.flatMap((c) =>
            c.ranges.map((r) => {
              const active =
                override?.bookcode === c.bookcode &&
                override?.startPage === r.startPage &&
                override?.endPage === r.endPage;
              return (
                <button
                  key={`${c.bookcode}-${r.startPage}-${r.endPage}`}
                  type="button"
                  disabled={disabled}
                  onClick={() =>
                    actions.onPickChip(item.rowKey, {
                      bookcode: c.bookcode,
                      bookName: c.bookName,
                      startPage: r.startPage,
                      endPage: r.endPage,
                    })
                  }
                  className={`px-2 py-0.5 rounded border text-[10.5px] ${
                    active
                      ? 'bg-emerald-500/15 border-emerald-500 text-emerald-600 font-semibold'
                      : isLight
                        ? 'bg-gray-50 border-gray-300 text-gray-700 hover:bg-gray-100'
                        : 'bg-gray-800 border-gray-700 text-gray-300 hover:bg-gray-700'
                  }`}
                >
                  {c.bookName} {r.label}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
