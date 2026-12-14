'use client';

import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { Zap, Loader2, Check, X } from 'lucide-react';
import {
  parseQuizReadiness,
  getSavedQuizProblemCount,
  TextbookLike,
} from '@/lib/quizRequestParser';
import { extractRealStudentId } from '@/lib/rowIdentity';
import { filterActiveAssignedBooks } from '@/lib/utils';
import { appendQuizLineToTodayTest } from '@/lib/quizTodayTestHelper';
import { CatalogChapterMeta } from '@/lib/quizCatalogFilter';
import { useQuizRequest, getCurrentTeacherId, QuizRequestState } from './hooks/useQuizRequest';
import { useQuizCartOptional } from './QuizCartContext';
import {
  QuizCartDraftPayload,
  QuizCompletedTodayTestInfo,
  QuizRequestModal,
  QuizSourceOption,
} from './QuizRequestModal';

interface QuizStudentLike {
  id: string;
  originalId?: string;
  name: string;
  courseName?: string;
  isMakeupRow?: boolean;
  assigned_books?: string[];
  book_courses?: Record<string, string>;
  todaySession?: {
    test_id?: string | null;
    test_status?: string | null;
    course_name?: string | null;
    moved_to_hour?: number | null;
    is_pure_makeup?: boolean | null;
  } | null;
}

interface QuizRequestButtonProps {
  student: QuizStudentLike;
  sources: QuizSourceOption[];
  masterTextbooks?: TextbookLike[];
  options?: {
    isLight?: boolean;
    compact?: boolean;
    currentTestText?: string;
    onSaveTodayTest?: (nextText: string) => Promise<unknown> | unknown;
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
  const onSaveTodayTest = options?.onSaveTodayTest;
  const [isModalOpen, setIsModalOpen] = useState(false);
  const localQuizState = useQuizRequest();
  const cart = useQuizCartOptional();
  const chapterCacheRef = useRef<Map<string, CatalogChapterMeta[]>>(new Map());

  const resolvedTestText =
    options?.currentTestText ??
    student.todaySession?.test_id ??
    student.todaySession?.test_status ??
    '';
  const latestTestTextRef = useRef<string>(resolvedTestText);
  useEffect(() => {
    latestTestTextRef.current = resolvedTestText;
  }, [resolvedTestText]);

  const realStudentId = student.originalId || extractRealStudentId(student.id);
  const primarySource = sources[0];
  const scopeKey = `${student.id}|${primarySource?.key || 'review'}|${cart?.selectedDate || ''}`;

  const quizState: QuizRequestState = useMemo(() => {
    if (!cart) return localQuizState;
    const scope = cart.singleScopes[scopeKey];
    const status = scope?.status || 'idle';
    return {
      status,
      message: scope?.message || null,
      requestId: scope?.requestId || null,
      isBusy: status === 'submitting' || status === 'pending' || status === 'processing',
      itemStatuses: scope?.itemStatuses || {},
      submitQuizRequest: async (payload, meta) => {
        const itemKey =
          meta?.itemKey || `${payload.bookcode}-${payload.start_page}-${payload.end_page}`;
        const itemLabel =
          meta?.itemLabel || `${payload.bookcode} p.${payload.start_page}~${payload.end_page}`;
        await cart.submitSingleQuiz({
          scopeKey,
          payload,
          itemKey,
          itemLabel,
          sessionTarget: {
            studentId: realStudentId,
            courseName: student.courseName || student.todaySession?.course_name || '정규',
            movedToHour: student.todaySession?.moved_to_hour ?? null,
            isPureMakeup: Boolean(student.isMakeupRow || student.todaySession?.is_pure_makeup),
            currentTestText: latestTestTextRef.current,
          },
          todayTestMeta: meta?.todayTestMeta,
        });
      },
      resetStatus: () => cart.resetSingleScope(scopeKey),
    };
  }, [
    cart,
    localQuizState,
    realStudentId,
    scopeKey,
    student.courseName,
    student.isMakeupRow,
    student.todaySession?.course_name,
    student.todaySession?.is_pure_makeup,
    student.todaySession?.moved_to_hour,
  ]);

  const handleAppendTodayTest = useCallback(
    async (info: QuizCompletedTodayTestInfo): Promise<{ appended: boolean }> => {
      if (!onSaveTodayTest) return { appended: false };
      const res = await appendQuizLineToTodayTest({
        bookcode: info.bookcode,
        bookName: info.bookName,
        startPage: info.startPage,
        endPage: info.endPage,
        problemCount: info.problemCount,
        sectionNames: info.sectionNames,
        chapterNames: info.chapterNames,
        currentTestText: latestTestTextRef.current,
        chapterCache: chapterCacheRef.current,
        onSaveTestText: async (nextText) => {
          latestTestTextRef.current = nextText;
          await onSaveTodayTest(nextText);
        },
      });
      return { appended: res.appended };
    },
    [onSaveTodayTest]
  );

  const readiness = useMemo(
    () =>
      parseQuizReadiness({
        homeworkJson: primarySource?.homeworkJson,
        homeworkText: primarySource?.homeworkText,
        masterTextbooks,
      }),
    [primarySource, masterTextbooks]
  );

  const handleAddToCart = useCallback(
    (draft: QuizCartDraftPayload) => {
      if (!cart) return;
      cart.addItem({
        studentId: realStudentId,
        courseName: student.courseName || student.todaySession?.course_name || '정규',
        movedToHour: student.todaySession?.moved_to_hour ?? null,
        isPureMakeup: Boolean(student.isMakeupRow || student.todaySession?.is_pure_makeup),
        bookcode: draft.bookcode,
        bookName: draft.bookName,
        startPage: draft.startPage,
        endPage: draft.endPage,
        problemCount: draft.problemCount,
        filtersJson: draft.filtersJson,
        sourceLabel: draft.sourceLabel,
      });
    },
    [
      cart,
      realStudentId,
      student.courseName,
      student.isMakeupRow,
      student.todaySession?.course_name,
      student.todaySession?.is_pure_makeup,
      student.todaySession?.moved_to_hour,
    ]
  );

  const handleOpenModal = (e: React.MouseEvent) => {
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
    ? `${readiness.bookName} p.${readiness.startPage}~${readiness.endPage} (${savedCount}문항) — 클릭하여 확인 후 요청`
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
      className="relative z-30 inline-flex items-center shrink-0"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        onClick={handleOpenModal}
        title={tooltip}
        className={`inline-flex items-center gap-0.5 rounded border font-medium tracking-tight transition-colors ${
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
            assignedBooks: filterActiveAssignedBooks(student.assigned_books, student.book_courses),
            sources,
            masterTextbooks,
            isLight,
            onAppendTodayTest: onSaveTodayTest ? handleAppendTodayTest : undefined,
            onAddToCart: cart ? handleAddToCart : undefined,
          }}
          quizState={quizState}
        />
      )}
    </div>
  );
}
