'use client';

import React, { useState, useMemo } from 'react';
import { Zap, Loader2, Check, SlidersHorizontal, X } from 'lucide-react';
import {
  parseQuizReadiness,
  getSavedQuizProblemCount,
  TextbookLike,
} from '@/lib/quizRequestParser';
import { extractRealStudentId } from '@/lib/rowIdentity';
import { useQuizRequest, getCurrentTeacherId } from './hooks/useQuizRequest';
import { QuizRequestModal, QuizSourceOption } from './QuizRequestModal';

interface QuizStudentLike {
  id: string;
  originalId?: string;
  name: string;
  assigned_books?: string[];
}

interface QuizRequestButtonProps {
  student: QuizStudentLike;
  sources: QuizSourceOption[];
  masterTextbooks?: TextbookLike[];
  options?: {
    isLight?: boolean;
    compact?: boolean;
  };
}

export function QuizRequestButton({
  student,
  sources,
  masterTextbooks = [],
  options,
}: QuizRequestButtonProps) {
  const isLight = options?.isLight ?? false;
  const compact = options?.compact ?? false;
  const [isModalOpen, setIsModalOpen] = useState(false);
  const quizState = useQuizRequest();

  const realStudentId = student.originalId || extractRealStudentId(student.id);
  const primarySource = sources[0];

  const readiness = useMemo(
    () =>
      parseQuizReadiness({
        homeworkJson: primarySource?.homeworkJson,
        homeworkText: primarySource?.homeworkText,
        masterTextbooks,
      }),
    [primarySource, masterTextbooks]
  );

  const handlePrimaryClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (quizState.isBusy) return;

    if (!readiness.ready || !readiness.bookcode || !readiness.startPage || !readiness.endPage) {
      setIsModalOpen(true);
      return;
    }

    const problemCount = getSavedQuizProblemCount(getCurrentTeacherId());
    await quizState.submitQuizRequest({
      student_id: realStudentId,
      student_name: student.name,
      bookcode: readiness.bookcode,
      start_page: readiness.startPage,
      end_page: readiness.endPage,
      problem_count: problemCount,
    });
  };

  const handleOpenModal = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsModalOpen(true);
  };

  const isErrorLike =
    quizState.status === 'failed' ||
    quizState.status === 'expired' ||
    quizState.status === 'timeout' ||
    quizState.status === 'error';

  const savedCount = getSavedQuizProblemCount(getCurrentTeacherId());
  const tooltip = readiness.ready
    ? `${readiness.bookName} p.${readiness.startPage}~${readiness.endPage} (${savedCount}문항) — 클릭 시 즉시 요청 / 우클릭 설정`
    : `${readiness.reason || '범위 확인 필요'} — 클릭하여 보완 후 요청`;

  const btnTone = quizState.status === 'completed'
    ? isLight
      ? 'bg-emerald-100 text-emerald-800 border-emerald-300 hover:bg-emerald-200'
      : 'bg-emerald-500/25 text-emerald-200 border-emerald-500/50 hover:bg-emerald-500/35'
    : readiness.ready
      ? isLight
        ? 'bg-emerald-50 text-emerald-700 border-emerald-300 hover:bg-emerald-100'
        : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/25'
      : isLight
        ? 'bg-white/80 text-gray-500 border-dashed border-gray-300 hover:bg-gray-50 hover:text-gray-700'
        : 'bg-gray-800/60 text-gray-400 border-dashed border-gray-600 hover:bg-gray-700 hover:text-gray-200';

  return (
    <div
      className="relative z-30 inline-flex items-center gap-0.5 shrink-0"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        disabled={quizState.isBusy}
        onClick={handlePrimaryClick}
        onContextMenu={handleOpenModal}
        title={tooltip}
        className={`inline-flex items-center gap-0.5 rounded border font-medium tracking-tight transition-colors disabled:opacity-60 ${
          compact ? 'px-1.5 py-0.5 text-[9px]' : 'px-1.5 py-0.5 text-[9.5px]'
        } ${btnTone}`}
      >
        {quizState.isBusy ? (
          <Loader2 size={10} className="animate-spin" />
        ) : quizState.status === 'completed' ? (
          <Check size={10} />
        ) : readiness.ready ? (
          <Zap size={10} />
        ) : null}
        <span>
          {quizState.isBusy ? '생성중' : quizState.status === 'completed' ? '완료' : 'Quiz'}
        </span>
      </button>

      {readiness.ready && (
        <button
          type="button"
          onClick={handleOpenModal}
          title="퀴즈 범위·문항 수 설정"
          className={`inline-flex items-center justify-center rounded border transition-colors ${
            compact ? 'w-4 h-4' : 'w-[18px] h-[18px]'
          } ${
            isLight
              ? 'bg-white text-gray-500 border-gray-300 hover:bg-gray-100 hover:text-gray-700'
              : 'bg-gray-800 text-gray-400 border-gray-600 hover:bg-gray-700 hover:text-gray-200'
          }`}
        >
          <SlidersHorizontal size={9} />
        </button>
      )}

      {isErrorLike && quizState.message && !isModalOpen && (
        <div
          className={`absolute right-0 top-full mt-1 z-[9000] w-60 p-2 rounded-md border shadow-lg text-[10.5px] leading-snug flex items-start gap-1.5 ${
            isLight
              ? 'bg-red-50 border-red-200 text-red-700'
              : 'bg-red-950/95 border-red-500/40 text-red-200'
          }`}
        >
          <span className="flex-1">{quizState.message}</span>
          <button
            type="button"
            onClick={() => quizState.resetStatus()}
            className="shrink-0 opacity-70 hover:opacity-100"
            aria-label="알림 닫기"
          >
            <X size={11} />
          </button>
        </div>
      )}

      {isModalOpen && (
        <QuizRequestModal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          context={{
            studentId: realStudentId,
            studentName: student.name,
            assignedBooks: student.assigned_books,
            sources,
            masterTextbooks,
            isLight,
          }}
          quizState={quizState}
        />
      )}
    </div>
  );
}
