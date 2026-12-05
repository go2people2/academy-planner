'use client';

import React, { useState, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, Zap, AlertTriangle } from 'lucide-react';
import { useModalEsc } from '@/hooks/useModalEsc';
import { QUIZ_BATCH_MAX_STUDENTS } from '@/lib/quizConstants';
import {
  getSavedQuizProblemCount,
  saveQuizProblemCount,
  getSavedQuizAddToTodayTest,
  saveQuizAddToTodayTest,
  TextbookLike,
} from '@/lib/quizRequestParser';
import {
  buildBatchQuizRows,
  BatchQuizRowItem,
  BatchQuizSourceKey,
  BatchQuizStudentLike,
  BatchQuizTargetPayload,
} from '@/lib/quizBatchPlanner';
import { CatalogChapterMeta, QuizFiltersJson } from '@/lib/quizCatalogFilter';
import { appendCompletedQuizToTodayTest } from '@/lib/quizTodayTestHelper';
import { useBatchQuizRequest } from './hooks/useBatchQuizRequest';
import { useQuizRequest, getCurrentTeacherId } from './hooks/useQuizRequest';
import { BatchQuizRow } from './BatchQuizRow';
import { BatchQuizCloseBanner, BatchQuizFooter } from './BatchQuizModalChrome';
import { QuizRequestModal } from './QuizRequestModal';

interface BatchQuizRequestModalProps {
  isOpen: boolean;
  onClose: () => void;
  students: BatchQuizStudentLike[];
  options: {
    masterTextbooks?: TextbookLike[];
    isLight?: boolean;
    onBatchSave?: (updates: Array<{ studentId: string; newData: Record<string, unknown>; prevData: Record<string, unknown> }>) => Promise<unknown> | unknown;
  };
}

const SOURCE_TABS: Array<{ key: BatchQuizSourceKey; label: string }> = [
  { key: 'review', label: '과제확인' },
  { key: 'completed', label: '수행진도' },
  { key: 'assign', label: '오늘 내준 숙제' },
];

type OverrideMap = Record<
  string,
  {
    bookcode: string;
    bookName: string;
    startPage: number;
    endPage: number;
    filtersJson?: QuizFiltersJson | null;
  }
>;

export function BatchQuizRequestModal({
  isOpen,
  onClose,
  students,
  options,
}: BatchQuizRequestModalProps) {
  const masterTextbooks = useMemo(() => options.masterTextbooks || [], [options.masterTextbooks]);
  const isLight = options.isLight ?? false;

  const [sourceKey, setSourceKey] = useState<BatchQuizSourceKey>('review');
  const [problemCount, setProblemCount] = useState<number>(() =>
    getSavedQuizProblemCount(getCurrentTeacherId())
  );
  const [addToTodayTest, setAddToTodayTest] = useState<boolean>(() =>
    getSavedQuizAddToTodayTest(getCurrentTeacherId())
  );
  const [overrides, setOverrides] = useState<OverrideMap>({});
  const [singleItem, setSingleItem] = useState<BatchQuizRowItem | null>(null);
  const [showCloseConfirm, setShowCloseConfirm] = useState(false);
  const chapterCacheRef = useRef<Map<string, CatalogChapterMeta[]>>(new Map());
  const latestTestMapRef = useRef<Map<string, string>>(new Map());

  const batch = useBatchQuizRequest();
  const singleQuizState = useQuizRequest();

  const rows = useMemo(
    () => buildBatchQuizRows({ students, sourceKey, masterTextbooks }),
    [students, sourceKey, masterTextbooks]
  );

  const [checkedKeys, setCheckedKeys] = useState<string[]>(() =>
    buildBatchQuizRows({ students, sourceKey: 'review', masterTextbooks })
      .filter((r) => r.ready)
      .map((r) => r.rowKey)
  );

  const handleRequestClose = () => {
    if (batch.isRunning) {
      setShowCloseConfirm(true);
      return;
    }
    onClose();
  };

  useModalEsc({ isOpen: isOpen && !singleItem, onClose: handleRequestClose });

  if (!isOpen || typeof document === 'undefined') return null;

  const handleSourceChange = (nextKey: BatchQuizSourceKey) => {
    if (batch.isRunning) return;
    setSourceKey(nextKey);
    setOverrides({});
    batch.resetAll();
    const nextRows = buildBatchQuizRows({ students, sourceKey: nextKey, masterTextbooks });
    setCheckedKeys(nextRows.filter((r) => r.ready).map((r) => r.rowKey));
  };

  const handleCountChange = (next: number) => {
    const clamped = Math.max(1, Math.min(30, next));
    setProblemCount(clamped);
    saveQuizProblemCount(getCurrentTeacherId(), clamped);
  };

  const handleToggleAddTodayTest = (checked: boolean) => {
    setAddToTodayTest(checked);
    saveQuizAddToTodayTest(getCurrentTeacherId(), checked);
  };

  const handleRunTargets = (targets: BatchQuizTargetPayload[]) => {
    void batch.runBatch(targets, {
      onItemCompleted: addToTodayTest
        ? async (completedItem) => {
            const matchedRow = rows.find((r) => r.rowKey === completedItem.rowKey);
            await appendCompletedQuizToTodayTest({
              item: completedItem,
              row: matchedRow,
              chapterCache: chapterCacheRef.current,
              latestTestMap: latestTestMapRef.current,
              onBatchSave: options.onBatchSave,
            });
          }
        : undefined,
    });
  };

  const handleToggleCheck = (rowKey: string) => {
    setCheckedKeys((prev) =>
      prev.includes(rowKey) ? prev.filter((k) => k !== rowKey) : [...prev, rowKey]
    );
  };

  const handlePickChip = (
    rowKey: string,
    picked: { bookcode: string; bookName: string; startPage: number; endPage: number }
  ) => {
    setOverrides((prev) => ({ ...prev, [rowKey]: picked }));
    setCheckedKeys((prev) => (prev.includes(rowKey) ? prev : [...prev, rowKey]));
  };

  const buildTargets = (keys: string[]): BatchQuizTargetPayload[] => {
    const keySet = new Set(keys);
    const list: BatchQuizTargetPayload[] = [];
    for (const r of rows) {
      if (!keySet.has(r.rowKey) || r.isDuplicate) continue;
      const ov = overrides[r.rowKey];
      const bookcode = ov?.bookcode || r.bookcode;
      const bookName = ov?.bookName || r.bookName || bookcode;
      const startPage = ov?.startPage ?? r.startPage;
      const endPage = ov?.endPage ?? r.endPage;
      if (!bookcode || !startPage || !endPage) continue;
      list.push({
        rowKey: r.rowKey,
        studentId: r.studentId,
        studentName: r.studentName,
        bookcode,
        bookName: bookName || bookcode,
        startPage,
        endPage,
        problemCount,
        filtersJson: ov?.filtersJson ?? null,
      });
    }
    return list;
  };

  const readyCount = rows.filter((r) => r.ready || Boolean(overrides[r.rowKey])).length;
  const needFixCount = rows.length - readyCount;
  const selectedTargets = buildTargets(checkedKeys);
  const selectedCount = selectedTargets.length;
  const isOverLimit = selectedCount > QUIZ_BATCH_MAX_STUDENTS;

  const failedKeys = rows
    .filter((r) => {
      const st = batch.progressMap[r.rowKey]?.status;
      return st === 'failed' || st === 'timeout' || st === 'error' || st === 'cancelled';
    })
    .map((r) => r.rowKey);

  const canRun = selectedCount > 0 && !isOverLimit && !batch.isRunning;

  const bgModal = isLight
    ? 'bg-white text-gray-900 border-gray-200'
    : 'bg-[#111827] text-gray-100 border-white/15';
  const inputCls = isLight
    ? 'bg-white border-gray-300 text-gray-900 focus:border-emerald-500'
    : 'bg-gray-900 border-gray-700 text-gray-100 focus:border-emerald-400';

  return createPortal(
    <div
      className="fixed inset-0 z-[11500] flex items-center justify-center bg-black/50 p-4"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) handleRequestClose();
      }}
    >
      <div
        className={`w-full max-w-2xl max-h-[88vh] flex flex-col rounded-xl border shadow-2xl ${bgModal}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 헤더 */}
        <div className={`flex items-center justify-between px-4 py-3 border-b ${isLight ? 'border-gray-200' : 'border-white/10'}`}>
          <div className="flex items-center gap-2">
            <Zap size={16} className="text-emerald-500" />
            <h3 className="text-sm font-semibold">일괄 퀴즈 PDF 요청</h3>
            <span className={`text-[11px] ${isLight ? 'text-gray-500' : 'text-gray-400'}`}>
              대상 {rows.length}명 · 즉시 가능 {readyCount}명 · 보완 필요 {needFixCount}명
            </span>
          </div>
          <button type="button" onClick={handleRequestClose} className="p-1 rounded hover:bg-gray-500/15" aria-label="닫기">
            <X size={16} />
          </button>
        </div>

        {showCloseConfirm && (
          <BatchQuizCloseBanner
            isLight={isLight}
            onContinue={() => setShowCloseConfirm(false)}
            onAbortAndClose={() => {
              batch.cancelRemaining();
              setShowCloseConfirm(false);
              onClose();
            }}
          />
        )}

        {/* 공통 설정 */}
        <div className={`px-4 py-2.5 border-b flex flex-wrap items-center justify-between gap-2 text-xs ${isLight ? 'bg-gray-50/70 border-gray-200' : 'bg-gray-900/40 border-white/10'}`}>
          <div className="flex items-center gap-1">
            {SOURCE_TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                disabled={batch.isRunning}
                onClick={() => handleSourceChange(t.key)}
                className={`px-2.5 py-1 rounded border text-[11px] font-medium disabled:opacity-50 ${
                  sourceKey === t.key
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : isLight
                      ? 'bg-white border-gray-200 text-gray-700 hover:bg-gray-100'
                      : 'bg-gray-800 border-gray-700 text-gray-300 hover:bg-gray-700'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <label className="text-[11px] font-medium">공통 문항 수</label>
              <input
                type="number"
                min={1}
                max={30}
                disabled={batch.isRunning}
                value={problemCount}
                onChange={(e) => {
                  const v = parseInt(e.target.value, 10);
                  if (Number.isInteger(v)) handleCountChange(v);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.currentTarget.blur();
                  }
                }}
                className={`w-16 px-2 py-1 text-center rounded border text-xs outline-none ${inputCls}`}
              />
            </div>

            <label className="inline-flex items-center gap-1.5 text-[11px] font-medium cursor-pointer select-none">
              <input
                type="checkbox"
                disabled={batch.isRunning}
                checked={addToTodayTest}
                onChange={(e) => handleToggleAddTodayTest(e.target.checked)}
                className="rounded border-gray-300 text-emerald-600 focus:ring-emerald-500 disabled:opacity-40"
              />
              <span>오늘 테스트에 추가</span>
            </label>
          </div>
        </div>

        {/* 학생 리스트 */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {batch.globalNotice && (
            <div className={`p-2.5 rounded-md border text-[11.5px] flex items-center gap-2 ${isLight ? 'bg-amber-50 border-amber-200 text-amber-800' : 'bg-amber-500/10 border-amber-500/30 text-amber-300'}`}>
              <AlertTriangle size={14} className="shrink-0" />
              <span>{batch.globalNotice}</span>
            </div>
          )}

          {rows.map((item) => (
            <BatchQuizRow
              key={item.rowKey}
              item={item}
              state={{
                isChecked: checkedKeys.includes(item.rowKey),
                problemCount,
                override: overrides[item.rowKey],
                progress: batch.progressMap[item.rowKey],
                disabled: batch.isRunning,
                isLight,
              }}
              actions={{
                onToggleCheck: handleToggleCheck,
                onPickChip: handlePickChip,
                onOpenSingleModal: (target) => {
                  singleQuizState.resetStatus();
                  setSingleItem(target);
                },
              }}
            />
          ))}
        </div>

        <BatchQuizFooter
          summary={{
            selectedCount,
            problemCount,
            failedCount: failedKeys.length,
            isRunning: batch.isRunning,
            canRun,
            isLight,
          }}
          actions={{
            onCancelRemaining: batch.cancelRemaining,
            onRetryFailed: () => handleRunTargets(buildTargets(failedKeys)),
            onClose: handleRequestClose,
            onRun: () => handleRunTargets(selectedTargets),
          }}
        />
      </div>

      {singleItem && (
        <QuizRequestModal
          isOpen={Boolean(singleItem)}
          onClose={() => setSingleItem(null)}
          context={{
            studentId: singleItem.studentId,
            studentName: singleItem.studentName,
            assignedBooks: singleItem.student.assigned_books,
            masterTextbooks,
            isLight,
            onApplyOverride: (applied) => {
              setOverrides((prev) => ({ ...prev, [singleItem.rowKey]: applied }));
              setCheckedKeys((prev) =>
                prev.includes(singleItem.rowKey) ? prev : [...prev, singleItem.rowKey]
              );
            },
            sources: [
              {
                key: 'review',
                label: '과제확인',
                homeworkJson: singleItem.student.lastSession?.homework_json,
                homeworkText: singleItem.student.lastSession?.homework_text,
              },
              {
                key: 'completed',
                label: '수행진도',
                homeworkJson: singleItem.student.todaySession?.completed_classwork_json,
                homeworkText: singleItem.student.todaySession?.completed_classwork_text,
              },
              {
                key: 'assign',
                label: '오늘 내준 숙제',
                homeworkJson: singleItem.student.todaySession?.homework_json,
                homeworkText: singleItem.student.todaySession?.homework_text,
              },
            ],
          }}
          quizState={singleQuizState}
        />
      )}
    </div>,
    document.body
  );
}
