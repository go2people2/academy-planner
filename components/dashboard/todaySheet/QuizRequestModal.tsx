'use client';

import React, { useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { X, Zap, Loader2, ChevronDown, ChevronUp, Check } from 'lucide-react';
import { useModalEsc } from '@/hooks/useModalEsc';
import {
  parseQuizReadiness,
  filterQuizEligibleTextbooks,
  getSavedQuizProblemCount,
  saveQuizProblemCount,
  HomeworkJsonLike,
  TextbookLike,
} from '@/lib/quizRequestParser';
import {
  computeQuizPoolSummary,
  buildQuizFiltersJson,
  ExcludedPageRange,
  QuizFiltersJson,
} from '@/lib/quizCatalogFilter';
import { QuizRequestState, getCurrentTeacherId } from './hooks/useQuizRequest';
import { useQuizCatalog } from './hooks/useQuizCatalog';
import { QuizRequestStatusList } from './QuizCandidateChips';
import { QuizSummaryLine } from './QuizSummaryLine';
import { QuizSectionFilter } from './QuizSectionFilter';
import { ExcludedRangeDraft } from './QuizPageCountFields';
import { QuizModalEditPanel } from './QuizModalEditPanel';

export interface QuizSourceOption {
  key: 'review' | 'completed' | 'assign' | 'history';
  label: string;
  homeworkJson?: HomeworkJsonLike[] | null;
  homeworkText?: string | null;
}

export interface QuizApplyOverridePayload {
  bookcode: string;
  bookName: string;
  startPage: number;
  endPage: number;
  filtersJson: QuizFiltersJson | null;
}

export interface QuizModalContext {
  studentId: string;
  studentName: string;
  assignedBooks?: string[];
  sources: QuizSourceOption[];
  masterTextbooks: TextbookLike[];
  isLight?: boolean;
  onApplyOverride?: (applied: QuizApplyOverridePayload) => void;
}

interface QuizRequestModalProps {
  isOpen: boolean;
  onClose: () => void;
  context: QuizModalContext;
  quizState: QuizRequestState;
}

function toValidExcludedRanges(drafts: ExcludedRangeDraft[]): ExcludedPageRange[] {
  const result: ExcludedPageRange[] = [];
  for (const d of drafts) {
    const s = parseInt(d.start, 10);
    const e = parseInt(d.end, 10);
    if (Number.isInteger(s) && Number.isInteger(e) && s >= 1 && e >= s) {
      result.push({ start_page: s, end_page: e });
    }
  }
  return result;
}

export function QuizRequestModal({
  isOpen,
  onClose,
  context,
  quizState,
}: QuizRequestModalProps) {
  const { studentId, studentName, assignedBooks, sources, masterTextbooks, isLight, onApplyOverride } = context;
  const isOverrideMode = Boolean(onApplyOverride);

  const eligibleBooks = useMemo(
    () => filterQuizEligibleTextbooks(masterTextbooks).books,
    [masterTextbooks]
  );

  const initialSource = sources[0];
  const initialReadiness = useMemo(
    () =>
      parseQuizReadiness({
        homeworkJson: initialSource?.homeworkJson,
        homeworkText: initialSource?.homeworkText,
        masterTextbooks,
      }),
    [initialSource, masterTextbooks]
  );

  const [selectedSourceKey, setSelectedSourceKey] = useState<string>(initialSource?.key || 'review');
  const [bookcode, setBookcode] = useState(initialReadiness.bookcode || '');
  const [startPage, setStartPage] = useState(
    initialReadiness.startPage ? String(initialReadiness.startPage) : ''
  );
  const [endPage, setEndPage] = useState(
    initialReadiness.endPage ? String(initialReadiness.endPage) : ''
  );
  const [problemCount, setProblemCount] = useState<number>(() =>
    getSavedQuizProblemCount(getCurrentTeacherId())
  );
  const [isEditOpen, setIsEditOpen] = useState<boolean>(() => !initialReadiness.ready);
  const [disabledSections, setDisabledSections] = useState<string[]>([]);
  const [excludedRanges, setExcludedRanges] = useState<ExcludedRangeDraft[]>([]);

  useModalEsc({ isOpen, onClose, isSaving: quizState.isBusy });

  const activeSource = useMemo(
    () => sources.find((s) => s.key === selectedSourceKey) || sources[0],
    [sources, selectedSourceKey]
  );

  const readiness = useMemo(
    () =>
      parseQuizReadiness({
        homeworkJson: activeSource?.homeworkJson,
        homeworkText: activeSource?.homeworkText,
        masterTextbooks,
      }),
    [activeSource, masterTextbooks]
  );

  const matchedBook = useMemo(
    () =>
      eligibleBooks.find((b) => b.bookcode === bookcode) ||
      masterTextbooks.find((b) => b.bookcode === bookcode) ||
      null,
    [eligibleBooks, masterTextbooks, bookcode]
  );
  const bookLabel = matchedBook?.custom_title || matchedBook?.title || '';

  const catalog = useQuizCatalog(bookcode, startPage, endPage);
  const validExcludedRanges = useMemo(
    () => toValidExcludedRanges(excludedRanges),
    [excludedRanges]
  );

  const poolSummary = useMemo(
    () =>
      computeQuizPoolSummary({
        problems: catalog.problems,
        excludedRanges: validExcludedRanges,
        disabledSections,
        problemCount,
      }),
    [catalog.problems, validExcludedRanges, disabledSections, problemCount]
  );

  const resetRangeFilters = () => {
    setDisabledSections([]);
    setExcludedRanges([]);
  };

  const handleSourceSelect = (nextKey: string) => {
    setSelectedSourceKey(nextKey);
    const nextSrc = sources.find((s) => s.key === nextKey);
    const nextReadiness = parseQuizReadiness({
      homeworkJson: nextSrc?.homeworkJson,
      homeworkText: nextSrc?.homeworkText,
      masterTextbooks,
    });
    setBookcode(nextReadiness.bookcode || '');
    setStartPage(nextReadiness.startPage ? String(nextReadiness.startPage) : '');
    setEndPage(nextReadiness.endPage ? String(nextReadiness.endPage) : '');
    resetRangeFilters();
  };

  if (!isOpen || typeof document === 'undefined') return null;

  const handleCountChange = (next: number) => {
    const clamped = Math.max(1, Math.min(30, next));
    setProblemCount(clamped);
    saveQuizProblemCount(getCurrentTeacherId(), clamped);
  };

  const handleToggleSection = (name: string) => {
    setDisabledSections((prev) =>
      prev.includes(name) ? prev.filter((s) => s !== name) : [...prev, name]
    );
  };

  const parsedStart = parseInt(startPage, 10);
  const parsedEnd = parseInt(endPage, 10);
  const isValidPageNum =
    Number.isInteger(parsedStart) &&
    Number.isInteger(parsedEnd) &&
    parsedStart >= 1 &&
    parsedEnd >= parsedStart;
  const matchedChapterNames = isValidPageNum
    ? catalog.chapters
        .filter((ch) => ch.start_page <= parsedEnd && ch.end_page >= parsedStart)
        .map((ch) => ch.chapter_name)
    : [];

  const isCatalogEmpty = catalog.hasRangeData && !catalog.isLoadingRange && poolSummary.remainingCount === 0;
  const canSubmit =
    Boolean(bookcode) &&
    Number.isInteger(parsedStart) &&
    Number.isInteger(parsedEnd) &&
    parsedStart >= 1 &&
    parsedEnd >= parsedStart &&
    !isCatalogEmpty &&
    !quizState.isBusy;

  const handleRequestClick = async () => {
    if (!canSubmit) return;
    const filtersJson = buildQuizFiltersJson({
      allSectionNames: poolSummary.sections.map((s) => s.name),
      disabledSections,
      excludedRanges: validExcludedRanges,
    });

    if (onApplyOverride) {
      onApplyOverride({
        bookcode,
        bookName: bookLabel || bookcode,
        startPage: parsedStart,
        endPage: parsedEnd,
        filtersJson,
      });
      onClose();
      return;
    }

    const itemKey = `${bookcode}-${parsedStart}-${parsedEnd}`;
    await quizState.submitQuizRequest(
      {
        student_id: studentId,
        student_name: studentName,
        bookcode,
        start_page: parsedStart,
        end_page: parsedEnd,
        problem_count: problemCount,
        filters_json: filtersJson,
      },
      { itemKey, itemLabel: `${bookLabel || bookcode} p.${parsedStart}~${parsedEnd}` }
    );
  };

  const bgModal = isLight
    ? 'bg-white text-gray-900 border-gray-200'
    : 'bg-[#111827] text-gray-100 border-white/15';

  return createPortal(
    <div
      className="fixed inset-0 z-[12000] flex items-center justify-center bg-black/50 p-4"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full max-w-md max-h-[90vh] overflow-y-auto rounded-xl border shadow-2xl ${bgModal}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={`flex items-center justify-between px-4 py-3 border-b ${isLight ? 'border-gray-200' : 'border-white/10'}`}>
          <div className="flex items-center gap-2">
            <Zap size={16} className="text-emerald-500" />
            <h3 className="text-sm font-semibold">{isOverrideMode ? '퀴즈 범위 보완' : '퀴즈 PDF 요청'}</h3>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-gray-500/15" aria-label="닫기">
            <X size={16} />
          </button>
        </div>

        <div className="p-4 space-y-3 text-xs">
          <QuizSummaryLine
            studentName={studentName}
            bookLabel={bookLabel}
            pageRange={{ start: startPage, end: endPage }}
            problemCount={problemCount}
            options={{ chapterNames: matchedChapterNames, isLight }}
          />

          <QuizSectionFilter
            summary={poolSummary}
            disabledSections={disabledSections}
            onToggleSection={handleToggleSection}
            options={{
              isLoading: catalog.isLoadingRange,
              hasCatalog: catalog.hasRangeData,
              problemCount,
              onResetSections: () => setDisabledSections([]),
              isLight,
            }}
          />

          <QuizRequestStatusList items={Object.values(quizState.itemStatuses)} />

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setIsEditOpen((prev) => !prev)}
              className={`inline-flex items-center gap-1 text-[11.5px] font-medium px-2 py-1 rounded transition-colors ${
                isLight ? 'text-gray-600 hover:bg-gray-100' : 'text-gray-300 hover:bg-gray-800'
              }`}
            >
              <span>범위·문항 수정</span>
              {isEditOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className={`px-3 py-1.5 rounded-md border text-xs ${
                  isLight ? 'border-gray-300 text-gray-700 hover:bg-gray-50' : 'border-gray-700 text-gray-300 hover:bg-gray-800'
                }`}
              >
                닫기
              </button>
              <button
                type="button"
                disabled={!canSubmit}
                onClick={handleRequestClick}
                className="px-3.5 py-1.5 rounded-md bg-emerald-600 text-white font-medium hover:bg-emerald-700 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5"
              >
                {isOverrideMode ? (
                  <Check size={13} />
                ) : quizState.isBusy ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Zap size={13} />
                )}
                {isOverrideMode ? '보완 확정' : '퀴즈 PDF 요청'}
              </button>
            </div>
          </div>

          {isEditOpen && (
            <QuizModalEditPanel
              data={{
                sources,
                selectedSourceKey,
                activeHomeworkText: activeSource?.homeworkText,
                candidates: readiness.candidates,
                masterTextbooks,
                assignedBooks,
                chapters: catalog.chapters,
                isLoadingChapters: catalog.isLoadingChapters,
                itemStatuses: quizState.itemStatuses,
                isLight,
              }}
              form={{ bookcode, startPage, endPage, problemCount, excludedRanges }}
              actions={{
                onSelectSource: handleSourceSelect,
                onSelectCandidate: (nextCode, nextStart, nextEnd) => {
                  setBookcode(nextCode);
                  setStartPage(nextStart ?? '');
                  setEndPage(nextEnd ?? '');
                  resetRangeFilters();
                },
                onSelectBookcode: (nextCode) => {
                  if (nextCode !== bookcode) {
                    setBookcode(nextCode);
                    setStartPage('');
                    setEndPage('');
                    resetRangeFilters();
                  }
                },
                onSelectChapterRange: (nextStart, nextEnd) => {
                  setStartPage(nextStart);
                  setEndPage(nextEnd);
                  resetRangeFilters();
                },
                onStartPageChange: setStartPage,
                onEndPageChange: setEndPage,
                onProblemCountChange: handleCountChange,
                onExcludedRangesChange: setExcludedRanges,
              }}
            />
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
