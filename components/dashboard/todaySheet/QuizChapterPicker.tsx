'use client';

import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Loader2, Check } from 'lucide-react';
import { CatalogChapterMeta } from '@/lib/quizCatalogFilter';

interface QuizChapterPickerProps {
  chapters: CatalogChapterMeta[];
  onSelectRange: (startPage: string, endPage: string) => void;
  options: {
    isLoading: boolean;
    hasPages: boolean;
    isLight?: boolean;
  };
}

export function QuizChapterPicker({
  chapters,
  onSelectRange,
  options,
}: QuizChapterPickerProps) {
  const { isLoading, hasPages, isLight = false } = options;
  const [userToggled, setUserToggled] = useState<boolean | null>(null);
  const [selectedCodes, setSelectedCodes] = useState<string[]>([]);

  if (isLoading) {
    return (
      <div className={`flex items-center gap-1.5 text-[11px] ${isLight ? 'text-gray-500' : 'text-gray-400'}`}>
        <Loader2 size={11} className="animate-spin" />
        <span>단원 목록 불러오는 중...</span>
      </div>
    );
  }

  if (chapters.length === 0) return null;

  const isOpen = userToggled !== null ? userToggled : !hasPages;

  const handleToggleChapter = (chapter: CatalogChapterMeta) => {
    const nextCodes = selectedCodes.includes(chapter.chapter_code)
      ? selectedCodes.filter((c) => c !== chapter.chapter_code)
      : [...selectedCodes, chapter.chapter_code];
    setSelectedCodes(nextCodes);

    if (nextCodes.length === 0) {
      onSelectRange('', '');
      return;
    }
    const picked = chapters.filter((ch) => nextCodes.includes(ch.chapter_code));
    const minStart = Math.min(...picked.map((ch) => ch.start_page));
    const maxEnd = Math.max(...picked.map((ch) => ch.end_page));
    onSelectRange(String(minStart), String(maxEnd));
  };

  return (
    <div className="space-y-1.5">
      <button
        type="button"
        onClick={() => setUserToggled(!isOpen)}
        className={`inline-flex items-center gap-1 text-[11px] font-medium ${
          isLight ? 'text-emerald-700 hover:text-emerald-800' : 'text-emerald-300 hover:text-emerald-200'
        }`}
      >
        <span>단원으로 범위 선택 ({chapters.length}개 단원)</span>
        {isOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
      </button>

      {isOpen && (
        <div className={`max-h-36 overflow-y-auto rounded-md border p-1.5 space-y-1 ${isLight ? 'bg-gray-50/70 border-gray-200' : 'bg-gray-900/60 border-gray-700'}`}>
          {chapters.map((ch) => {
            const isSelected = selectedCodes.includes(ch.chapter_code);
            return (
              <button
                key={ch.chapter_code}
                type="button"
                onClick={() => handleToggleChapter(ch)}
                className={`w-full text-left px-2 py-1 rounded border text-[11px] flex items-center justify-between gap-2 transition-colors ${
                  isSelected
                    ? 'bg-emerald-600 text-white border-emerald-600 font-medium'
                    : isLight
                      ? 'bg-white border-gray-200 text-gray-800 hover:bg-emerald-50/60'
                      : 'bg-gray-800/80 border-gray-700 text-gray-200 hover:bg-gray-700'
                }`}
              >
                <span className="inline-flex items-center gap-1 min-w-0">
                  {isSelected && <Check size={11} className="shrink-0" />}
                  <span className="truncate">{ch.chapter_name}</span>
                </span>
                <span className={`text-[10px] shrink-0 ${isSelected ? 'text-emerald-100' : 'text-gray-400'}`}>
                  p.{ch.start_page}~{ch.end_page} ({ch.problem_count})
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
