'use client';

import React from 'react';
import { ParsedQuizCandidate, TextbookLike } from '@/lib/quizRequestParser';
import { CatalogChapterMeta } from '@/lib/quizCatalogFilter';
import { QuizRequestItemStatus } from './hooks/useQuizRequest';
import { QuizTextbookPicker } from './QuizTextbookPicker';
import { QuizCandidateChips } from './QuizCandidateChips';
import { QuizPageCountFields, ExcludedRangeDraft } from './QuizPageCountFields';
import { QuizChapterPicker } from './QuizChapterPicker';
import { QuizSourceOption } from './QuizRequestModal';

interface QuizModalEditPanelProps {
  data: {
    sources: QuizSourceOption[];
    selectedSourceKey: string;
    activeHomeworkText?: string | null;
    candidates: ParsedQuizCandidate[];
    masterTextbooks: TextbookLike[];
    assignedBooks?: string[];
    chapters: CatalogChapterMeta[];
    isLoadingChapters: boolean;
    itemStatuses: Record<string, QuizRequestItemStatus>;
    isLight?: boolean;
  };
  form: {
    bookcode: string;
    startPage: string;
    endPage: string;
    problemCount: number;
    excludedRanges: ExcludedRangeDraft[];
  };
  actions: {
    onSelectSource: (key: string) => void;
    onSelectCandidate: (bookcode: string, startPage?: string, endPage?: string) => void;
    onSelectBookcode: (bookcode: string) => void;
    onSelectChapterRange: (startPage: string, endPage: string) => void;
    onStartPageChange: (v: string) => void;
    onEndPageChange: (v: string) => void;
    onProblemCountChange: (count: number) => void;
    onExcludedRangesChange: (next: ExcludedRangeDraft[]) => void;
  };
}

export function QuizModalEditPanel({ data, form, actions }: QuizModalEditPanelProps) {
  const {
    sources,
    selectedSourceKey,
    activeHomeworkText,
    candidates,
    masterTextbooks,
    assignedBooks,
    chapters,
    isLoadingChapters,
    itemStatuses,
    isLight = false,
  } = data;

  return (
    <div className={`pt-3 space-y-3.5 border-t ${isLight ? 'border-gray-200' : 'border-white/10'}`}>
      {sources.length > 1 && (
        <div className="flex gap-1.5">
          {sources.map((src) => (
            <button
              key={src.key}
              type="button"
              onClick={() => actions.onSelectSource(src.key)}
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

      {activeHomeworkText && (
        <div className={`p-2 rounded-md text-[11px] whitespace-pre-wrap max-h-20 overflow-y-auto border ${isLight ? 'bg-gray-50 border-gray-200 text-gray-600' : 'bg-gray-900/70 border-gray-800 text-gray-300'}`}>
          {activeHomeworkText}
        </div>
      )}

      <QuizCandidateChips
        candidates={candidates}
        selection={{ bookcode: form.bookcode, startPage: form.startPage, endPage: form.endPage }}
        itemStatuses={itemStatuses}
        isLight={isLight}
        onSelect={actions.onSelectCandidate}
      />

      <QuizTextbookPicker
        masterTextbooks={masterTextbooks}
        selectedBookcode={form.bookcode}
        onSelectBookcode={actions.onSelectBookcode}
        options={{ assignedBooks, isLight }}
      />

      {form.bookcode && (
        <QuizChapterPicker
          key={form.bookcode}
          chapters={chapters}
          onSelectRange={actions.onSelectChapterRange}
          options={{
            isLoading: isLoadingChapters,
            hasPages: Boolean(form.startPage.trim() && form.endPage.trim()),
            isLight,
          }}
        />
      )}

      <QuizPageCountFields
        values={{
          startPage: form.startPage,
          endPage: form.endPage,
          problemCount: form.problemCount,
          excludedRanges: form.excludedRanges,
        }}
        handlers={{
          onStartPageChange: actions.onStartPageChange,
          onEndPageChange: actions.onEndPageChange,
          onProblemCountChange: actions.onProblemCountChange,
          onExcludedRangesChange: actions.onExcludedRangesChange,
        }}
        isLight={isLight}
      />
    </div>
  );
}
