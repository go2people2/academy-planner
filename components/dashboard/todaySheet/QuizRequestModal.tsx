'use client';

import React, { useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { X, Zap, Loader2 } from 'lucide-react';
import { useModalEsc } from '@/hooks/useModalEsc';
import {
  parseQuizReadiness,
  filterQuizEligibleTextbooks,
  getSavedQuizProblemCount,
  saveQuizProblemCount,
  TextbookLike,
} from '@/lib/quizRequestParser';
import { QuizRequestState, getCurrentTeacherId } from './hooks/useQuizRequest';
import { QuizTextbookPicker } from './QuizTextbookPicker';
import { QuizCandidateChips, QuizRequestStatusList } from './QuizCandidateChips';

export interface QuizSourceOption {
  key: 'review' | 'completed' | 'assign' | 'history';
  label: string;
  homeworkJson?: Array<{ book_name?: string; range?: string }> | null;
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

const PRESET_COUNTS = [4, 6, 7, 8, 10];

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    const matchedBook = eligibleBooks.find((b) => b.bookcode === bookcode);
    const bookLabel = matchedBook?.custom_title || matchedBook?.title || bookcode;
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
  const inputCls = isLight
    ? 'bg-white border-gray-300 text-gray-900 focus:border-emerald-500'
    : 'bg-gray-900 border-gray-700 text-gray-100 focus:border-emerald-400';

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
            <h3 className="text-sm font-semibold">{studentName} 퀴즈 PDF 요청</h3>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-gray-500/15" aria-label="닫기">
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3.5 text-xs">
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

          <div className="space-y-1">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label className="block text-[11px] font-medium">시작 페이지</label>
                <input
                  type="number"
                  min={1}
                  max={2000}
                  value={startPage}
                  onChange={(e) => setStartPage(e.target.value)}
                  placeholder="예: 9"
                  className={`w-full px-2.5 py-1.5 rounded-md border outline-none ${inputCls}`}
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[11px] font-medium">끝 페이지</label>
                <input
                  type="number"
                  min={1}
                  max={2000}
                  value={endPage}
                  onChange={(e) => setEndPage(e.target.value)}
                  placeholder="예: 13"
                  className={`w-full px-2.5 py-1.5 rounded-md border outline-none ${inputCls}`}
                />
              </div>
            </div>
            {(!startPage.trim() || !endPage.trim()) && (
              <p className={`text-[11px] ${isLight ? 'text-amber-600' : 'text-amber-400'}`}>
                페이지를 입력해 주세요
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-medium">문항 수 (선생님별 자동 저장)</label>
              <input
                type="number"
                min={1}
                max={30}
                value={problemCount}
                onChange={(e) => {
                  const v = parseInt(e.target.value, 10);
                  if (Number.isInteger(v)) handleCountChange(v);
                }}
                className={`w-16 px-2 py-0.5 text-center rounded border outline-none ${inputCls}`}
              />
            </div>
            <div className="flex gap-1.5">
              {PRESET_COUNTS.map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => handleCountChange(cnt)}
                  className={`flex-1 py-1 rounded border text-[11px] font-medium ${
                    problemCount === cnt
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : isLight
                        ? 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                        : 'bg-gray-800 text-gray-300 border-gray-700 hover:bg-gray-700'
                  }`}
                >
                  {cnt}문항
                </button>
              ))}
            </div>
          </div>

          <QuizRequestStatusList items={Object.values(quizState.itemStatuses)} />

          <div className="flex justify-end gap-2 pt-1">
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
              type="submit"
              disabled={!canSubmit}
              className="px-3.5 py-1.5 rounded-md bg-emerald-600 text-white font-medium hover:bg-emerald-700 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5"
            >
              {quizState.isBusy ? <Loader2 size={13} className="animate-spin" /> : <Zap size={13} />}
              퀴즈 생성 요청
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
