'use client';

import React, { useState, useMemo } from 'react';
import { Search, Check, BookOpen, X } from 'lucide-react';
import { filterQuizEligibleTextbooks, TextbookLike } from '@/lib/quizRequestParser';

interface QuizTextbookPickerProps {
  masterTextbooks: TextbookLike[];
  selectedBookcode: string;
  onSelectBookcode: (bookcode: string) => void;
  options?: {
    assignedBooks?: string[];
    isLight?: boolean;
  };
}

const MAX_SEARCH_RESULTS = 20;

function getBookLabel(book: TextbookLike): string {
  return book.custom_title || book.title || book.bookcode || '';
}

function partitionAssignedBooks(
  eligibleBooks: TextbookLike[],
  assignedBooks: string[] = []
) {
  const valid = eligibleBooks.filter((b) => b.bookcode);
  const assignedLower = assignedBooks
    .map((b) => b.replace(/\[[^\]]*\]/g, '').trim().toLowerCase())
    .filter(Boolean);

  const assigned: TextbookLike[] = [];
  const others: TextbookLike[] = [];

  for (const book of valid) {
    const title = getBookLabel(book).toLowerCase();
    const rawTitle = (book.title || '').toLowerCase();
    const code = (book.bookcode || '').toLowerCase();
    const isAssigned = assignedLower.some(
      (a) =>
        a === code ||
        (title && (a.includes(title) || title.includes(a))) ||
        (rawTitle && (a.includes(rawTitle) || rawTitle.includes(a)))
    );
    if (isAssigned) assigned.push(book);
    else others.push(book);
  }
  return { assigned, others };
}

export function QuizTextbookPicker({
  masterTextbooks,
  selectedBookcode,
  onSelectBookcode,
  options,
}: QuizTextbookPickerProps) {
  const isLight = options?.isLight ?? false;
  const assignedBooks = options?.assignedBooks;
  const [searchQuery, setSearchQuery] = useState('');

  const { books: eligibleBooks, isFilteredByHn } = useMemo(
    () => filterQuizEligibleTextbooks(masterTextbooks),
    [masterTextbooks]
  );

  const { assigned, others } = useMemo(
    () => partitionAssignedBooks(eligibleBooks, assignedBooks),
    [eligibleBooks, assignedBooks]
  );

  const selectedBook = useMemo(
    () => eligibleBooks.find((b) => b.bookcode === selectedBookcode) || null,
    [eligibleBooks, selectedBookcode]
  );

  const trimmedQuery = searchQuery.trim().toLowerCase();
  const matchedSearch = useMemo(() => {
    if (!trimmedQuery) return [];
    const pool = assigned.length > 0 ? others : eligibleBooks.filter((b) => b.bookcode);
    return pool.filter((b) => {
      const label = getBookLabel(b).toLowerCase();
      const rawTitle = (b.title || '').toLowerCase();
      const code = (b.bookcode || '').toLowerCase();
      return label.includes(trimmedQuery) || rawTitle.includes(trimmedQuery) || code.includes(trimmedQuery);
    });
  }, [trimmedQuery, assigned.length, others, eligibleBooks]);

  const inputCls = isLight
    ? 'bg-white border-gray-300 text-gray-900 placeholder:text-gray-400 focus:border-emerald-500'
    : 'bg-gray-900 border-gray-700 text-gray-100 placeholder:text-gray-500 focus:border-emerald-400';

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label className="text-[11px] font-medium">
          교재 선택 {isFilteredByHn && <span className="text-[10px] text-emerald-600">(오답노트 연동 교재)</span>}
        </label>
        {selectedBook && (
          <span className="text-[10.5px] font-medium text-emerald-600 flex items-center gap-1 truncate max-w-[200px]">
            <BookOpen size={11} className="shrink-0" />
            <span className="truncate">{getBookLabel(selectedBook)}</span>
          </span>
        )}
      </div>

      {/* 1) 학생 배정 교재 영역 */}
      {assigned.length > 0 ? (
        <div className="space-y-1">
          <div className={`text-[10px] ${isLight ? 'text-gray-500' : 'text-gray-400'}`}>
            학생 배정 교재
          </div>
          <div className="flex flex-wrap gap-1.5">
            {assigned.map((b) => {
              const isSelected = b.bookcode === selectedBookcode;
              return (
                <button
                  key={b.bookcode}
                  type="button"
                  onClick={() => onSelectBookcode(b.bookcode!)}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] transition-colors ${
                    isSelected
                      ? 'bg-emerald-600 text-white border-emerald-600 font-medium'
                      : isLight
                        ? 'bg-emerald-50/60 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                        : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200 hover:bg-emerald-500/20'
                  }`}
                >
                  {isSelected && <Check size={11} />}
                  <span>{getBookLabel(b)}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className={`text-[10.5px] px-2 py-1 rounded border border-dashed ${isLight ? 'bg-gray-50 border-gray-200 text-gray-500' : 'bg-gray-900/50 border-gray-700 text-gray-400'}`}>
          배정된 오답노트 교재 없음
        </div>
      )}

      {/* 2) 나머지 오답노트 교재 검색 */}
      <div className="space-y-1">
        <div className="relative">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              assigned.length > 0
                ? `다른 오답노트 교재 검색 (${others.length}권)...`
                : `오답노트 교재 검색 (${eligibleBooks.length}권)...`
            }
            className={`w-full pl-7 pr-7 py-1.5 rounded-md border text-xs outline-none ${inputCls}`}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
              aria-label="검색어 지우기"
            >
              <X size={12} />
            </button>
          )}
        </div>

        {trimmedQuery && (
          <div className={`max-h-36 overflow-y-auto rounded-md border divide-y ${isLight ? 'bg-white border-gray-200 divide-gray-100' : 'bg-gray-900 border-gray-700 divide-gray-800'}`}>
            {matchedSearch.length === 0 ? (
              <div className="px-2.5 py-2 text-[11px] text-gray-400">
                검색 결과가 없습니다.
              </div>
            ) : (
              <>
                {matchedSearch.slice(0, MAX_SEARCH_RESULTS).map((b) => {
                  const isSelected = b.bookcode === selectedBookcode;
                  return (
                    <button
                      key={b.bookcode}
                      type="button"
                      onClick={() => {
                        onSelectBookcode(b.bookcode!);
                        setSearchQuery('');
                      }}
                      className={`w-full text-left px-2.5 py-1.5 text-[11px] flex items-center justify-between gap-2 transition-colors ${
                        isSelected
                          ? 'bg-emerald-500/15 text-emerald-600 font-semibold'
                          : isLight
                            ? 'hover:bg-gray-50 text-gray-800'
                            : 'hover:bg-gray-800 text-gray-200'
                      }`}
                    >
                      <span className="truncate">{getBookLabel(b)}</span>
                      <span className="text-[10px] text-gray-400 font-mono shrink-0">{b.bookcode}</span>
                    </button>
                  );
                })}
                {matchedSearch.length > MAX_SEARCH_RESULTS && (
                  <div className="px-2.5 py-1 text-[10px] text-gray-400">
                    외 {matchedSearch.length - MAX_SEARCH_RESULTS}권 더 있음 — 검색어를 더 입력해 주세요.
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
