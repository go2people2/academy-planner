'use client';

import React from 'react';
import { Check, Loader2, Pencil, Trash2, AlertCircle } from 'lucide-react';
import { QuizCartItem } from '@/lib/quizCartStorage';

interface QuizCartRowProps {
  item: QuizCartItem;
  studentName: string;
  state: {
    checked: boolean;
    isLight?: boolean;
    disabled?: boolean;
  };
  actions: {
    onToggleCheck: (id: string) => void;
    onEdit: (item: QuizCartItem) => void;
    onRemove: (id: string) => void;
  };
}

function getStatusBadge(item: QuizCartItem, isLight?: boolean) {
  if (item.status === 'completed') {
    return (
      <span
        className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold ${
          isLight ? 'bg-emerald-100 text-emerald-800' : 'bg-emerald-500/20 text-emerald-300'
        }`}
      >
        <Check size={10} /> 인쇄 완료
      </span>
    );
  }
  if (item.status === 'submitting' || item.status === 'processing' || (item.status === 'pending' && item.requestId)) {
    const label =
      item.status === 'submitting'
        ? '전송 중'
        : item.status === 'processing'
          ? 'PDF 생성 중'
          : '응답 대기';
    return (
      <span
        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold ${
          isLight ? 'bg-blue-100 text-blue-700' : 'bg-blue-500/20 text-blue-300'
        }`}
      >
        <Loader2 size={10} className="animate-spin" /> {label}
      </span>
    );
  }
  if (item.status === 'failed' || item.status === 'expired' || item.status === 'timeout' || item.status === 'error') {
    return (
      <span
        className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold ${
          isLight ? 'bg-red-100 text-red-700' : 'bg-red-500/20 text-red-300'
        }`}
      >
        <AlertCircle size={10} /> 실패
      </span>
    );
  }
  return (
    <span
      className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
        isLight ? 'bg-gray-100 text-gray-600' : 'bg-white/10 text-gray-300'
      }`}
    >
      대기
    </span>
  );
}

export function QuizCartRow({ item, studentName, state, actions }: QuizCartRowProps) {
  const { checked, isLight, disabled } = state;
  const isCompleted = item.status === 'completed';
  const isInFlight =
    item.status === 'submitting' ||
    item.status === 'processing' ||
    (item.status === 'pending' && Boolean(item.requestId));
  const canSelect = !isInFlight && !disabled;

  const sectionCount = item.filtersJson?.section_names?.length || 0;
  const excludedCount = item.filtersJson?.excluded_ranges?.length || 0;

  return (
    <div
      className={`flex items-start gap-2.5 px-3 py-2.5 rounded-lg border transition-colors ${
        isCompleted
          ? isLight
            ? 'bg-emerald-50/50 border-emerald-200/80 opacity-85'
            : 'bg-emerald-500/5 border-emerald-500/20 opacity-85'
          : isLight
            ? 'bg-white border-gray-200 hover:bg-gray-50'
            : 'bg-white/[0.03] border-white/10 hover:bg-white/[0.06]'
      }`}
    >
      <input
        type="checkbox"
        checked={canSelect ? checked : false}
        disabled={!canSelect}
        onChange={() => actions.onToggleCheck(item.id)}
        className="mt-1 rounded accent-emerald-600 disabled:opacity-40"
      />

      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center flex-wrap gap-1.5">
          <span className="font-semibold text-[12px]">{studentName}</span>
          {item.sourceLabel && (
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] ${
                isLight ? 'bg-blue-50 text-blue-700' : 'bg-blue-500/15 text-blue-300'
              }`}
            >
              {item.sourceLabel}
            </span>
          )}
          {getStatusBadge(item, isLight)}
        </div>

        <div className={`text-[11.5px] ${isLight ? 'text-gray-700' : 'text-gray-200'}`}>
          <span className="font-medium">{item.bookName}</span>
          <span className="mx-1.5 opacity-50">·</span>
          <span className="tabular-nums">
            p.{item.startPage}~{item.endPage}
          </span>
          <span className="mx-1.5 opacity-50">·</span>
          <span>{item.problemCount}문항</span>
          {(sectionCount > 0 || excludedCount > 0) && (
            <span className={`ml-1.5 text-[10.5px] ${isLight ? 'text-gray-500' : 'text-gray-400'}`}>
              ({[sectionCount > 0 ? `코너 ${sectionCount}` : '', excludedCount > 0 ? `제외 ${excludedCount}구간` : ''].filter(Boolean).join(', ')})
            </span>
          )}
        </div>

        {item.errorMessage && (
          <p className={`text-[10.5px] leading-snug ${isLight ? 'text-red-600' : 'text-red-300'}`}>
            {item.errorMessage}
          </p>
        )}
      </div>

      <div className="flex items-center gap-1 shrink-0">
        {!isCompleted && !isInFlight && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => actions.onEdit(item)}
            title="교재·범위 수정"
            className={`p-1 rounded transition-colors disabled:opacity-40 ${
              isLight ? 'text-gray-500 hover:bg-gray-200' : 'text-gray-400 hover:bg-white/10'
            }`}
          >
            <Pencil size={13} />
          </button>
        )}
        {!isInFlight && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => actions.onRemove(item.id)}
            title="바구니에서 제거"
            className={`p-1 rounded transition-colors disabled:opacity-40 ${
              isLight ? 'text-gray-400 hover:text-red-600 hover:bg-red-50' : 'text-gray-500 hover:text-red-400 hover:bg-red-500/10'
            }`}
          >
            <Trash2 size={13} />
          </button>
        )}
      </div>
    </div>
  );
}
