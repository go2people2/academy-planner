'use client';

import React, { useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { X, Zap, Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import { useModalEsc } from '@/hooks/useModalEsc';
import {
  parseQuizReadiness,
  getSavedQuizProblemCount,
  saveQuizProblemCount,
  TextbookLike,
} from '@/lib/quizRequestParser';
import { QuizRequestState, getCurrentTeacherId } from './hooks/useQuizRequest';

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

function partitionTextbooks(
  masterTextbooks: TextbookLike[],
  assignedBooks: string[] = []
) {
  const valid = masterTextbooks.filter((b) => b.bookcode);
  const assignedLower = assignedBooks
    .map((b) => b.replace(/\[[^\]]*\]/g, '').trim().toLowerCase())
    .filter(Boolean);

  const assigned: TextbookLike[] = [];
  const others: TextbookLike[] = [];

  for (const book of valid) {
    const title = (book.custom_title || book.title || '').toLowerCase();
    const code = (book.bookcode || '').toLowerCase();
    const isAssigned = assignedLower.some(
      (a) => a === code || (title && (a.includes(title) || title.includes(a)))
    );
    if (isAssigned) assigned.push(book);
    else others.push(book);
  }
  return { assigned, others };
}

export function QuizRequestModal({
  isOpen,
  onClose,
  context,
  quizState,
}: QuizRequestModalProps) {
  const { studentId, studentName, assignedBooks, sources, masterTextbooks, isLight } = context;

  const { assigned, others } = useMemo(
    () => partitionTextbooks(masterTextbooks, assignedBooks),
    [masterTextbooks, assignedBooks]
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
  const [bookcode, setBookcode] = useState(initialReadiness.bookcode || assigned[0]?.bookcode || '');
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
    setBookcode(nextReadiness.bookcode || assigned[0]?.bookcode || '');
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
    await quizState.submitQuizRequest({
      student_id: studentId,
      student_name: studentName,
      bookcode,
      start_page: parsedStart,
      end_page: parsedEnd,
      problem_count: problemCount,
    });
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
        className={`w-full max-w-md rounded-xl border shadow-2xl ${bgModal}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={`flex items-center justify-between px-4 py-3 border-b ${isLight ? 'border-gray-200' : 'border-white/10'}`}>
          <div className="flex items-center gap-2">
            <Zap size={16} className="text-emerald-500" />
            <h3 className="text-sm font-semibold">{studentName} 퀴즈 PDF 요청</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-gray-500/15"
            aria-label="닫기"
          >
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

          {readiness.candidates.length > 0 && (
            <div className="space-y-1">
              <div className="text-[11px] font-medium text-gray-500">감지된 범위 (클릭하여 선택)</div>
              <div className="flex flex-wrap gap-1.5">
                {readiness.candidates.flatMap((c) =>
                  c.ranges.length > 0
                    ? c.ranges.map((r) => (
                        <button
                          key={`${c.bookcode}-${r.startPage}-${r.endPage}`}
                          type="button"
                          onClick={() => {
                            setBookcode(c.bookcode);
                            setStartPage(String(r.startPage));
                            setEndPage(String(r.endPage));
                          }}
                          className={`px-2 py-1 rounded border text-[11px] ${
                            bookcode === c.bookcode &&
                            startPage === String(r.startPage) &&
                            endPage === String(r.endPage)
                              ? 'bg-emerald-500/15 border-emerald-500 text-emerald-600 font-semibold'
                              : isLight
                                ? 'bg-white border-gray-300 text-gray-700 hover:bg-gray-50'
                                : 'bg-gray-800 border-gray-700 text-gray-200 hover:bg-gray-700'
                          }`}
                        >
                          {c.bookName} {r.label}
                        </button>
                      ))
                    : [
                        <button
                          key={c.bookcode}
                          type="button"
                          onClick={() => setBookcode(c.bookcode)}
                          className={`px-2 py-1 rounded border text-[11px] ${
                            bookcode === c.bookcode
                              ? 'bg-emerald-500/15 border-emerald-500 text-emerald-600 font-semibold'
                              : isLight
                                ? 'bg-white border-gray-300 text-gray-700'
                                : 'bg-gray-800 border-gray-700 text-gray-200'
                          }`}
                        >
                          {c.bookName}
                        </button>,
                      ]
                )}
              </div>
            </div>
          )}

          <div className="space-y-1">
            <label className="block text-[11px] font-medium">교재 선택</label>
            <select
              value={bookcode}
              onChange={(e) => setBookcode(e.target.value)}
              className={`w-full px-2.5 py-1.5 rounded-md border outline-none ${inputCls}`}
            >
              <option value="">-- 교재를 선택하세요 --</option>
              {assigned.length > 0 && (
                <optgroup label="학생 배정 교재">
                  {assigned.map((b) => (
                    <option key={`a-${b.bookcode}`} value={b.bookcode}>
                      {b.custom_title || b.title || b.bookcode}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="전체 교재">
                {others.map((b) => (
                  <option key={`o-${b.bookcode}`} value={b.bookcode}>
                    {b.custom_title || b.title || b.bookcode}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>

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

          {quizState.message && (
            <div
              className={`flex items-start gap-2 p-2.5 rounded-md text-[11px] border ${
                quizState.status === 'completed'
                  ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-600'
                  : quizState.isBusy
                    ? 'bg-blue-500/10 border-blue-500/40 text-blue-600'
                    : 'bg-red-500/10 border-red-500/40 text-red-600'
              }`}
            >
              {quizState.isBusy && <Loader2 size={14} className="animate-spin shrink-0 mt-0.5" />}
              {quizState.status === 'completed' && <CheckCircle2 size={14} className="shrink-0 mt-0.5" />}
              {!quizState.isBusy && quizState.status !== 'completed' && (
                <AlertCircle size={14} className="shrink-0 mt-0.5" />
              )}
              <span>{quizState.message}</span>
            </div>
          )}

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
