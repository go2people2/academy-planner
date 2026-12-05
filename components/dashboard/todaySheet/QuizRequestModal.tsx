'use client';

import React, { useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { X, Zap, Loader2, ChevronDown, ChevronUp } from 'lucide-react';
import { useModalEsc } from '@/hooks/useModalEsc';
import {
  parseQuizReadiness,
  filterQuizEligibleTextbooks,
  getSavedQuizProblemCount,
  saveQuizProblemCount,
  HomeworkJsonLike,
  TextbookLike,
} from '@/lib/quizRequestParser';
import { QuizRequestState, getCurrentTeacherId } from './hooks/useQuizRequest';
import { QuizTextbookPicker } from './QuizTextbookPicker';
import { QuizCandidateChips, QuizRequestStatusList } from './QuizCandidateChips';
import { QuizSummaryLine } from './QuizSummaryLine';
import { QuizPageCountFields } from './QuizPageCountFields';

export interface QuizSourceOption {
  key: 'review' | 'completed' | 'assign' | 'history';
  label: string;
  homeworkJson?: HomeworkJsonLike[] | null;
  homeworkText?: string | null;
}

export interface QuizModalContext {
  studentId: string;
  studentName: string;
  assignedBooks?: string[];
  sources: QuizSourceOption[];
  masterTextbooks: TextbookLike[];
  isLight?: boolean;
}

interface QuizRequestModalProps {
  isOpen: boolean;
  onClose: () => void;
  context: QuizModalContext;
  quizState: QuizRequestState;
}

export function QuizRequestModal({
  isOpen,
  onClose,
  context,
  quizState,
}: QuizRequestModalProps) {
  const { studentId, studentName, assignedBooks, sources, masterTextbooks, isLight } = context;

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
  };

  if (!isOpen || typeof document === 'undefined') return null;

  const handleCountChange = (next: number) => {
    const clamped = Math.max(1, Math.min(30, next));
    setProblemCount(clamped);
    saveQuizProblemCount(getCurrentTeacherId(), clamped);
  };

  const parsedStart = parseInt(startPage, 10);
  const parsedEnd = parseInt(endPage, 10);
  const canSubmit =
    Boolean(bookcode) &&
    Number.isInteger(parsedStart) &&
    Number.isInteger(parsedEnd) &&
    parsedStart >= 1 &&
    parsedEnd >= parsedStart &&
    !quizState.isBusy;

  const handleRequestClick = async () => {
    if (!canSubmit) return;
    const itemKey = `${bookcode}-${parsedStart}-${parsedEnd}`;
    await quizState.submitQuizRequest(
      {
        student_id: studentId,
        student_name: studentName,
        bookcode,
        start_page: parsedStart,
        end_page: parsedEnd,
        problem_count: problemCount,
      },
      { itemKey, itemLabel: `${bookLabel} p.${parsedStart}~${parsedEnd}` }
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
            <h3 className="text-sm font-semibold">퀴즈 PDF 요청</h3>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-gray-500/15" aria-label="닫기">
            <X size={16} />
          </button>
        </div>

        <div className="p-4 space-y-3.5 text-xs">
          <QuizSummaryLine
            studentName={studentName}
            bookLabel={bookLabel}
            pageRange={{ start: startPage, end: endPage }}
            problemCount={problemCount}
            isLight={isLight}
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
                {quizState.isBusy ? <Loader2 size={13} className="animate-spin" /> : <Zap size={13} />}
                퀴즈 PDF 요청
              </button>
            </div>
          </div>

          {isEditOpen && (
            <div className={`pt-3 space-y-3.5 border-t ${isLight ? 'border-gray-200' : 'border-white/10'}`}>
              {sources.length > 1 && (
                <div className="flex gap-1.5">
                  {sources.map((src) => (
                    <button
                      key={src.key}
                      type="button"
                      onClick={() => handleSourceSelect(src.key)}
                      className={`flex-1 py-1.5 px-2 rounded-md border font-medium transition-colors ${
                        selectedSourceKey === src.key
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : isLight
                            ? 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                            : 'bg-gray-800 text-gray-300 border-gray-700 hover:bg-gray-700'
                      }`}
                    >
                      {src.label}
                    </button>
                  ))}
                </div>
              )}

              {activeSource?.homeworkText && (
                <div className={`p-2 rounded-md text-[11px] whitespace-pre-wrap max-h-20 overflow-y-auto border ${isLight ? 'bg-gray-50 border-gray-200 text-gray-600' : 'bg-gray-900/70 border-gray-800 text-gray-300'}`}>
                  {activeSource.homeworkText}
                </div>
              )}

              <QuizCandidateChips
                candidates={readiness.candidates}
                selection={{ bookcode, startPage, endPage }}
                itemStatuses={quizState.itemStatuses}
                isLight={isLight}
                onSelect={(nextCode, nextStart, nextEnd) => {
                  setBookcode(nextCode);
                  setStartPage(nextStart ?? '');
                  setEndPage(nextEnd ?? '');
                }}
              />

              <QuizTextbookPicker
                masterTextbooks={masterTextbooks}
                selectedBookcode={bookcode}
                onSelectBookcode={(nextCode) => {
                  if (nextCode !== bookcode) {
                    setBookcode(nextCode);
                    setStartPage('');
                    setEndPage('');
                  }
                }}
                options={{ assignedBooks, isLight }}
              />

              <QuizPageCountFields
                values={{ startPage, endPage, problemCount }}
                handlers={{
                  onStartPageChange: setStartPage,
                  onEndPageChange: setEndPage,
                  onProblemCountChange: handleCountChange,
                }}
                isLight={isLight}
              />
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
