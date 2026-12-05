'use client';

import React from 'react';
import { Plus, X } from 'lucide-react';

export interface ExcludedRangeDraft {
  id: string;
  start: string;
  end: string;
}

interface QuizPageCountFieldsProps {
  values: {
    startPage: string;
    endPage: string;
    problemCount: number;
    excludedRanges: ExcludedRangeDraft[];
  };
  handlers: {
    onStartPageChange: (v: string) => void;
    onEndPageChange: (v: string) => void;
    onProblemCountChange: (count: number) => void;
    onExcludedRangesChange: (next: ExcludedRangeDraft[]) => void;
  };
  isLight?: boolean;
}

const PRESET_COUNTS = [4, 6, 7, 8, 10];

function handleInputEnterBlur(e: React.KeyboardEvent<HTMLInputElement>) {
  if (e.key === 'Enter') {
    e.preventDefault();
    e.currentTarget.blur();
  }
}

export function QuizPageCountFields({
  values,
  handlers,
  isLight = false,
}: QuizPageCountFieldsProps) {
  const { startPage, endPage, problemCount, excludedRanges } = values;
  const {
    onStartPageChange,
    onEndPageChange,
    onProblemCountChange,
    onExcludedRangesChange,
  } = handlers;

  const inputCls = isLight
    ? 'bg-white border-gray-300 text-gray-900 focus:border-emerald-500'
    : 'bg-gray-900 border-gray-700 text-gray-100 focus:border-emerald-400';

  const handleAddExclude = () => {
    const id = `ex_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    onExcludedRangesChange([...excludedRanges, { id, start: '', end: '' }]);
  };

  const handleUpdateExclude = (id: string, field: 'start' | 'end', val: string) => {
    onExcludedRangesChange(
      excludedRanges.map((r) => (r.id === id ? { ...r, [field]: val } : r))
    );
  };

  const handleRemoveExclude = (id: string) => {
    onExcludedRangesChange(excludedRanges.filter((r) => r.id !== id));
  };

  return (
    <>
      <div className="space-y-1.5">
        <div className="grid grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <label className="block text-[11px] font-medium">시작 페이지</label>
            <input
              type="number"
              min={1}
              max={2000}
              value={startPage}
              onChange={(e) => onStartPageChange(e.target.value)}
              onKeyDown={handleInputEnterBlur}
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
              onChange={(e) => onEndPageChange(e.target.value)}
              onKeyDown={handleInputEnterBlur}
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

        {excludedRanges.length > 0 && (
          <div className="space-y-1.5 pt-1">
            <div className={`text-[10.5px] font-medium ${isLight ? 'text-gray-500' : 'text-gray-400'}`}>
              제외할 페이지 구간
            </div>
            {excludedRanges.map((r) => (
              <div key={r.id} className="flex items-center gap-1.5">
                <input
                  type="number"
                  min={1}
                  max={2000}
                  value={r.start}
                  onChange={(e) => handleUpdateExclude(r.id, 'start', e.target.value)}
                  onKeyDown={handleInputEnterBlur}
                  placeholder="제외 시작"
                  className={`flex-1 px-2 py-1 rounded border text-[11px] outline-none ${inputCls}`}
                />
                <span className="text-gray-400">~</span>
                <input
                  type="number"
                  min={1}
                  max={2000}
                  value={r.end}
                  onChange={(e) => handleUpdateExclude(r.id, 'end', e.target.value)}
                  onKeyDown={handleInputEnterBlur}
                  placeholder="제외 끝"
                  className={`flex-1 px-2 py-1 rounded border text-[11px] outline-none ${inputCls}`}
                />
                <button
                  type="button"
                  onClick={() => handleRemoveExclude(r.id)}
                  className="p-1 rounded text-gray-400 hover:text-red-500"
                  aria-label="제외 구간 삭제"
                >
                  <X size={13} />
                </button>
              </div>
            ))}
          </div>
        )}

        <button
          type="button"
          onClick={handleAddExclude}
          className={`inline-flex items-center gap-1 text-[10.5px] font-medium ${
            isLight ? 'text-gray-500 hover:text-emerald-700' : 'text-gray-400 hover:text-emerald-300'
          }`}
        >
          <Plus size={11} />
          <span>제외 페이지 추가</span>
        </button>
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
              if (Number.isInteger(v)) onProblemCountChange(v);
            }}
            onKeyDown={handleInputEnterBlur}
            className={`w-16 px-2 py-0.5 text-center rounded border outline-none ${inputCls}`}
          />
        </div>
        <div className="flex gap-1.5">
          {PRESET_COUNTS.map((cnt) => (
            <button
              key={cnt}
              type="button"
              onClick={() => onProblemCountChange(cnt)}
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
    </>
  );
}
