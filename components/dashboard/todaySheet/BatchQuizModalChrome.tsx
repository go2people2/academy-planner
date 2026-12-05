'use client';

import React from 'react';
import { Zap, Loader2, Square, RotateCcw } from 'lucide-react';
import {
  QUIZ_BATCH_MAX_STUDENTS,
  QUIZ_ESTIMATED_PAGES_PER_STUDENT,
} from '@/lib/quizConstants';

interface BatchQuizCloseBannerProps {
  onContinue: () => void;
  onAbortAndClose: () => void;
  isLight?: boolean;
}

export function BatchQuizCloseBanner({
  onContinue,
  onAbortAndClose,
  isLight = false,
}: BatchQuizCloseBannerProps) {
  return (
    <div
      className={`px-4 py-2.5 border-b text-xs flex items-center justify-between gap-3 ${
        isLight
          ? 'bg-amber-50 border-amber-200 text-amber-900'
          : 'bg-amber-500/15 border-amber-500/30 text-amber-200'
      }`}
    >
      <span>남은 큐는 중단되며, 이미 보낸 요청은 호크마노트에서 그대로 처리됩니다. 닫을까요?</span>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onContinue}
          className="px-2.5 py-1 rounded border text-[11px] border-current/30"
        >
          계속 진행
        </button>
        <button
          type="button"
          onClick={onAbortAndClose}
          className="px-2.5 py-1 rounded bg-red-600 text-white text-[11px] font-medium hover:bg-red-700"
        >
          중단하고 닫기
        </button>
      </div>
    </div>
  );
}

interface BatchQuizFooterProps {
  summary: {
    selectedCount: number;
    problemCount: number;
    failedCount: number;
    isRunning: boolean;
    canRun: boolean;
    isLight?: boolean;
  };
  actions: {
    onCancelRemaining: () => void;
    onRetryFailed: () => void;
    onClose: () => void;
    onRun: () => void;
  };
}

export function BatchQuizFooter({ summary, actions }: BatchQuizFooterProps) {
  const { selectedCount, problemCount, failedCount, isRunning, canRun, isLight = false } = summary;
  const isOverLimit = selectedCount > QUIZ_BATCH_MAX_STUDENTS;
  const totalProblems = selectedCount * problemCount;
  const estimatedPages = selectedCount * QUIZ_ESTIMATED_PAGES_PER_STUDENT;

  return (
    <div
      className={`px-4 py-3 border-t space-y-2 text-xs ${
        isLight ? 'border-gray-200 bg-gray-50/70' : 'border-white/10 bg-gray-900/50'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className={`text-[12px] font-medium ${isOverLimit ? 'text-red-600' : ''}`}>
          선택 {selectedCount}명 · 총 {totalProblems}문항 · 예상 {estimatedPages}장(단면 기준 학생당 {QUIZ_ESTIMATED_PAGES_PER_STUDENT}장)
        </div>
        {isOverLimit && (
          <span className="text-[11px] text-red-600 font-medium">
            한 번에 최대 {QUIZ_BATCH_MAX_STUDENTS}명까지 요청할 수 있습니다.
          </span>
        )}
      </div>

      <div className="flex items-center justify-end gap-2">
        {isRunning ? (
          <button
            type="button"
            onClick={actions.onCancelRemaining}
            className="px-3 py-1.5 rounded-md bg-red-600 text-white font-medium hover:bg-red-700 flex items-center gap-1.5"
          >
            <Square size={12} />
            남은 요청 취소
          </button>
        ) : (
          <>
            {failedCount > 0 && (
              <button
                type="button"
                onClick={actions.onRetryFailed}
                className={`px-3 py-1.5 rounded-md border font-medium flex items-center gap-1.5 ${
                  isLight
                    ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                    : 'border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                }`}
              >
                <RotateCcw size={12} />
                실패 건만 재요청 ({failedCount})
              </button>
            )}
            <button
              type="button"
              onClick={actions.onClose}
              className={`px-3 py-1.5 rounded-md border ${
                isLight ? 'border-gray-300 text-gray-700 hover:bg-gray-50' : 'border-gray-700 text-gray-300 hover:bg-gray-800'
              }`}
            >
              닫기
            </button>
            <button
              type="button"
              disabled={!canRun}
              onClick={actions.onRun}
              className="px-4 py-1.5 rounded-md bg-emerald-600 text-white font-medium hover:bg-emerald-700 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5"
            >
              {isRunning ? <Loader2 size={13} className="animate-spin" /> : <Zap size={13} />}
              선택한 {selectedCount}명 퀴즈 PDF 요청
            </button>
          </>
        )}
      </div>
    </div>
  );
}
