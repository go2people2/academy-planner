'use client';

import React from 'react';
import { Check, ChevronDown, ChevronUp, ClipboardPlus, Loader2, ShoppingBag, Zap } from 'lucide-react';

interface QuizRequestModalFooterProps {
  state: {
    isOverrideMode: boolean;
    isEditOpen: boolean;
    canSubmit: boolean;
    isBusy: boolean;
    isLight?: boolean;
    showAddTodayTest: boolean;
    addToTodayTest: boolean;
    showAddToCart?: boolean;
    showAddTodayTestOnly?: boolean;
    isAddingTestOnly?: boolean;
  };
  actions: {
    onToggleEdit: () => void;
    onToggleAddTodayTest: (checked: boolean) => void;
    onAddToCart?: () => void;
    onAddTodayTestOnly?: () => void;
    onClose: () => void;
    onSubmit: () => void;
  };
}

export function QuizRequestModalFooter({ state, actions }: QuizRequestModalFooterProps) {
  const {
    isOverrideMode,
    isEditOpen,
    canSubmit,
    isBusy,
    isLight,
    showAddTodayTest,
    addToTodayTest,
    showAddToCart,
    showAddTodayTestOnly,
    isAddingTestOnly,
  } = state;

  return (
    <div className="space-y-2.5">
      {showAddTodayTest && (
        <label
          className={`flex items-center gap-1.5 text-[11px] cursor-pointer select-none ${
            isLight ? 'text-gray-700' : 'text-gray-300'
          }`}
        >
          <input
            type="checkbox"
            checked={addToTodayTest}
            onChange={(e) => actions.onToggleAddTodayTest(e.target.checked)}
            className="rounded accent-emerald-600"
          />
          <span>완료 시 오늘 테스트에 자동 추가</span>
        </label>
      )}

      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={actions.onToggleEdit}
          className={`inline-flex items-center gap-1 text-[11.5px] font-medium px-2 py-1 rounded transition-colors ${
            isLight ? 'text-gray-600 hover:bg-gray-100' : 'text-gray-300 hover:bg-gray-800'
          }`}
        >
          <span>범위·문항 수정</span>
          {isEditOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </button>

        <div className="flex items-center gap-1.5 flex-wrap justify-end">
          <button
            type="button"
            onClick={actions.onClose}
            className={`px-2.5 py-1.5 rounded-md border text-xs ${
              isLight ? 'border-gray-300 text-gray-700 hover:bg-gray-50' : 'border-gray-700 text-gray-300 hover:bg-gray-800'
            }`}
          >
            닫기
          </button>
          {showAddTodayTestOnly && actions.onAddTodayTestOnly && (
            <button
              type="button"
              disabled={!canSubmit || isAddingTestOnly}
              onClick={actions.onAddTodayTestOnly}
              className={`px-2.5 py-1.5 rounded-md border text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1 ${
                isLight
                  ? 'border-indigo-300 bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                  : 'border-indigo-500/40 bg-indigo-500/15 text-indigo-300 hover:bg-indigo-500/25'
              }`}
            >
              {isAddingTestOnly ? (
                <Loader2 size={12} className="animate-spin" />
              ) : (
                <ClipboardPlus size={12} />
              )}
              테스트만 추가
            </button>
          )}
          {showAddToCart && actions.onAddToCart && (
            <button
              type="button"
              disabled={!canSubmit || isAddingTestOnly}
              onClick={actions.onAddToCart}
              className={`px-2.5 py-1.5 rounded-md border text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1 ${
                isLight
                  ? 'border-blue-300 bg-blue-50 text-blue-700 hover:bg-blue-100'
                  : 'border-blue-500/40 bg-blue-500/15 text-blue-300 hover:bg-blue-500/25'
              }`}
            >
              <ShoppingBag size={12} />
              바구니 담기
            </button>
          )}
          <button
            type="button"
            disabled={!canSubmit || isAddingTestOnly}
            onClick={actions.onSubmit}
            className="px-3 py-1.5 rounded-md bg-emerald-600 text-white font-medium hover:bg-emerald-700 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5"
          >
            {isOverrideMode ? (
              <Check size={13} />
            ) : isBusy ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <Zap size={13} />
            )}
            {isOverrideMode ? '보완 확정' : '퀴즈 PDF 요청'}
          </button>
        </div>
      </div>
    </div>
  );
}
