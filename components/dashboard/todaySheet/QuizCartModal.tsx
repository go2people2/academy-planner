'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ClipboardPlus, Loader2, Printer, ShoppingBag, Sparkles, Square, Trash2, X } from 'lucide-react';
import { useModalEsc } from '@/hooks/useModalEsc';
import {
  getSavedQuizAddToTodayTest,
  getSavedQuizProblemCount,
  saveQuizAddToTodayTest,
  TextbookLike,
} from '@/lib/quizRequestParser';
import { BatchQuizSourceKey, BatchQuizStudentLike, buildBatchQuizRows } from '@/lib/quizBatchPlanner';
import { extractRealStudentId } from '@/lib/rowIdentity';
import { filterActiveAssignedBooks } from '@/lib/utils';
import { QuizCartItem } from '@/lib/quizCartStorage';
import { useQuizCartOptional } from './QuizCartContext';
import { getCurrentTeacherId, useQuizRequest } from './hooks/useQuizRequest';
import { QuizCartRow } from './QuizCartRow';
import { QuizRequestModal } from './QuizRequestModal';

interface QuizCartModalProps {
  isOpen: boolean;
  onClose: () => void;
  students: BatchQuizStudentLike[];
  options: {
    masterTextbooks?: TextbookLike[];
    isLight?: boolean;
  };
}

const isItemInFlight = (it: QuizCartItem) =>
  it.status === 'submitting' ||
  it.status === 'processing' ||
  (it.status === 'pending' && Boolean(it.requestId));

const isItemRunnable = (it: QuizCartItem) => it.status !== 'completed' && !isItemInFlight(it);

const AUTO_ADD_SOURCE_OPTIONS: Array<{ key: BatchQuizSourceKey; label: string }> = [
  { key: 'review', label: '오늘 검사할 숙제 (과제확인)' },
  { key: 'prev_review', label: '지난 번 검사할 숙제 (1회 전)' },
  { key: 'prev_review_2', label: '2회 전 검사할 숙제' },
  { key: 'completed', label: '오늘 수행진도' },
  { key: 'assign', label: '오늘 내준 숙제' },
];

function formatSourceDateLabel(sourceKey: BatchQuizSourceKey, sourceDate?: string): string {
  const shortDate = sourceDate ? sourceDate.slice(5) : '';
  if (sourceKey === 'prev_review' || sourceKey === 'prev_review_2') {
    return shortDate ? `${shortDate} 과제확인` : '이전 과제확인';
  }
  if (sourceKey === 'review') {
    return shortDate ? `${shortDate} 과제확인` : '과제확인';
  }
  if (sourceKey === 'completed') return '수행진도';
  return '오늘 내준 숙제';
}

export function QuizCartModal({ isOpen, onClose, students, options }: QuizCartModalProps) {
  const { masterTextbooks = [], isLight } = options;
  const cart = useQuizCartOptional();
  const editDummyQuizState = useQuizRequest();

  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [editingItem, setEditingItem] = useState<QuizCartItem | null>(null);
  const [autoSourceKey, setAutoSourceKey] = useState<BatchQuizSourceKey>('review');
  const [autoAddNotice, setAutoAddNotice] = useState<string | null>(null);
  const [isApplyingTestOnly, setIsApplyingTestOnly] = useState(false);
  const [addToTodayTest, setAddToTodayTest] = useState<boolean>(() =>
    getSavedQuizAddToTodayTest(getCurrentTeacherId())
  );

  const items = cart?.items || [];
  const isBatchRunning = cart?.isBatchRunning ?? false;
  const isBusy = isBatchRunning || isApplyingTestOnly;

  useModalEsc({ isOpen, onClose, isSaving: isBusy });

  const selectableItems = useMemo(() => items.filter((it) => !isItemInFlight(it)), [items]);
  const runnableItems = useMemo(() => items.filter(isItemRunnable), [items]);
  const completedCount = useMemo(
    () => items.filter((it) => it.status === 'completed').length,
    [items]
  );

  // 새로 담긴 미완료 항목 자동 체크, 삭제/진행중 항목은 체크 해제 (완료 항목은 수동 체크 시 유지)
  useEffect(() => {
    const selectableIdSet = new Set(selectableItems.map((it) => it.id));
    setCheckedIds((prev) => {
      const kept = prev.filter((id) => selectableIdSet.has(id));
      const keptSet = new Set(kept);
      const newlyAdded = runnableItems
        .filter((it) => it.status === 'pending' && !keptSet.has(it.id))
        .map((it) => it.id);
      return newlyAdded.length > 0 ? [...kept, ...newlyAdded] : kept;
    });
  }, [selectableItems, runnableItems]);

  if (!isOpen || typeof document === 'undefined' || !cart) return null;

  const selectedAllIds = checkedIds.filter((id) =>
    selectableItems.some((it) => it.id === id)
  );
  const selectedRunnableIds = checkedIds.filter((id) =>
    runnableItems.some((it) => it.id === id)
  );
  const selectedRunnableCount = selectedRunnableIds.length;
  const isAllSelected =
    selectableItems.length > 0 && selectedAllIds.length === selectableItems.length;

  const handleToggleAll = () => {
    if (isAllSelected) {
      setCheckedIds([]);
    } else {
      setCheckedIds(selectableItems.map((it) => it.id));
    }
  };

  const handleToggleOne = (id: string) => {
    setCheckedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleToggleTodayTest = (checked: boolean) => {
    setAddToTodayTest(checked);
    saveQuizAddToTodayTest(getCurrentTeacherId(), checked);
  };

  const handleAutoAddTodayStudents = () => {
    const rows = buildBatchQuizRows({
      students,
      sourceKey: autoSourceKey,
      masterTextbooks,
      selectedDate: cart.selectedDate,
    });
    const defaultCount = getSavedQuizProblemCount(getCurrentTeacherId());
    const existingKeys = new Set(
      items.map((it) => `${it.studentId}|${it.bookcode}|${it.startPage}|${it.endPage}`)
    );

    let addedCount = 0;
    const skipCounts = {
      no_record: 0,
      absent_or_invalid: 0,
      duplicate: 0,
      unmatched: 0,
    };
    const skippedSamples: Array<{
      allLogsCount: number;
      sourceDate: string | null;
      skipCategory: string;
      reason: string | null;
    }> = [];

    const recordSkip = (
      category: keyof typeof skipCounts,
      row: (typeof rows)[number],
      reasonOverride?: string
    ) => {
      skipCounts[category] += 1;
      if (skippedSamples.length < 3) {
        skippedSamples.push({
          allLogsCount: Array.isArray(row.student.allLogs) ? row.student.allLogs.length : 0,
          sourceDate: row.sourceDate || null,
          skipCategory: category,
          reason: reasonOverride || row.reason || null,
        });
      }
    };

    rows.forEach((row) => {
      if (!row.ready || !row.bookcode || !row.startPage || !row.endPage) {
        recordSkip(row.skipCategory || 'unmatched', row);
        return;
      }
      const key = `${row.studentId}|${row.bookcode}|${row.startPage}|${row.endPage}`;
      if (existingKeys.has(key)) {
        recordSkip('duplicate', row, '바구니 중복');
        return;
      }
      existingKeys.add(key);
      addedCount += 1;
      cart.addItem({
        studentId: row.studentId,
        courseName: row.courseLabel || '정규',
        bookcode: row.bookcode,
        bookName: row.bookName || row.bookcode,
        startPage: row.startPage,
        endPage: row.endPage,
        problemCount: defaultCount,
        filtersJson: null,
        sourceLabel: formatSourceDateLabel(autoSourceKey, row.sourceDate),
      });
    });

    const totalSkipped =
      skipCounts.no_record +
      skipCounts.absent_or_invalid +
      skipCounts.duplicate +
      skipCounts.unmatched;

    if (skippedSamples.length > 0) {
      console.debug('[QuizCartModal] auto-add skipped sample (no PII):', {
        sourceKey: autoSourceKey,
        selectedDate: cart.selectedDate,
        counts: skipCounts,
        samples: skippedSamples,
      });
    }

    if (totalSkipped > 0) {
      setAutoAddNotice(
        `${addedCount}명 담김 · 제외 ${totalSkipped}명 (기록 없음 ${skipCounts.no_record} / 결석·무효 ${skipCounts.absent_or_invalid} / 중복 ${skipCounts.duplicate} / 교재·범위 미매칭 ${skipCounts.unmatched})`
      );
    } else {
      setAutoAddNotice(`${addedCount}명 담김`);
    }
  };

  const handleRunPrint = () => {
    if (selectedRunnableCount === 0 || isBusy) return;
    void cart.runCartBatch(selectedRunnableIds, { addToTodayTest });
  };

  const handleApplyTodayTestOnly = async () => {
    if (selectedAllIds.length === 0 || isBusy) return;
    setIsApplyingTestOnly(true);
    try {
      const { applied, alreadyExists } = await cart.applyItemsToTodayTestOnly(selectedAllIds);
      setAutoAddNotice(`오늘 테스트 올리기 완료: ${applied}건 반영, ${alreadyExists}건 이미 있음`);
    } finally {
      setIsApplyingTestOnly(false);
    }
  };

  const handleClearPending = () => {
    if (runnableItems.length === 0 || isBusy) return;
    cart.clearPendingItems();
    setAutoAddNotice('미완료 항목을 비웠습니다.');
  };

  const handleClearAll = () => {
    if (items.length === 0 || isBusy) return;
    const ok = window.confirm(
      `오늘(${cart.selectedDate}) 퀴즈바구니의 모든 항목(${items.length}건)을 비우시겠습니까?\n※ 완료 기록도 삭제됩니다.`
    );
    if (!ok) return;
    cart.clearCart();
    setCheckedIds([]);
    setAutoAddNotice('퀴즈바구니를 전체 비웠습니다.');
  };

  const bgModal = isLight
    ? 'bg-white text-gray-900 border-gray-200'
    : 'bg-[#111827] text-gray-100 border-white/15';

  return createPortal(
    <div
      className="fixed inset-0 z-[12000] flex items-center justify-center bg-black/55 p-4"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget && !isBatchRunning) onClose();
      }}
    >
      <div
        className={`w-full max-w-2xl max-h-[88vh] flex flex-col rounded-xl border shadow-2xl ${bgModal}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className={`flex items-center justify-between px-4 py-3 border-b ${
            isLight ? 'border-gray-200' : 'border-white/10'
          }`}
        >
          <div className="flex items-center gap-2">
            <ShoppingBag size={16} className="text-emerald-500" />
            <h3 className="text-sm font-semibold">퀴즈바구니</h3>
            <span
              className={`px-2 py-0.5 rounded text-[11px] font-medium tabular-nums ${
                isLight ? 'bg-gray-100 text-gray-600' : 'bg-white/10 text-gray-300'
              }`}
            >
              {cart.selectedDate}
            </span>
            <span className={`text-[11px] ${isLight ? 'text-gray-500' : 'text-gray-400'}`}>
              총 {items.length}건 · 대기 {runnableItems.length} · 완료 {completedCount}
            </span>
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

        <div
          className={`px-4 py-2 border-b text-xs space-y-1.5 ${
            isLight ? 'bg-gray-50/70 border-gray-200' : 'bg-white/[0.02] border-white/10'
          }`}
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 flex-wrap">
              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={isAllSelected}
                  disabled={selectableItems.length === 0 || isBusy}
                  onChange={handleToggleAll}
                  className="rounded accent-emerald-600"
                />
                <span>전체 선택 ({selectedAllIds.length}/{selectableItems.length})</span>
              </label>

              {runnableItems.length > 0 && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleClearPending}
                  className={`px-2 py-0.5 rounded border text-[10.5px] font-medium transition-colors disabled:opacity-40 ${
                    isLight
                      ? 'border-gray-300 text-gray-600 hover:bg-gray-100'
                      : 'border-white/15 text-gray-300 hover:bg-white/10'
                  }`}
                >
                  미완료 비우기
                </button>
              )}

              {items.length > 0 && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleClearAll}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10.5px] font-medium transition-colors disabled:opacity-40 ${
                    isLight
                      ? 'border-rose-200 text-rose-600 hover:bg-rose-50'
                      : 'border-rose-500/30 text-rose-300 hover:bg-rose-500/15'
                  }`}
                >
                  <Trash2 size={10} />
                  전체 비우기
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <select
                value={autoSourceKey}
                disabled={isBusy}
                onChange={(e) => {
                  setAutoSourceKey(e.target.value as BatchQuizSourceKey);
                  setAutoAddNotice(null);
                }}
                className={`px-2 py-1 rounded-md border text-[11px] font-medium outline-none disabled:opacity-40 ${
                  isLight
                    ? 'bg-white border-gray-300 text-gray-800'
                    : 'bg-[#0f172a] border-white/15 text-gray-200'
                }`}
              >
                {AUTO_ADD_SOURCE_OPTIONS.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                disabled={isBusy}
                onClick={handleAutoAddTodayStudents}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors disabled:opacity-40 ${
                  isLight
                    ? 'border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100'
                    : 'border-blue-500/30 bg-blue-500/15 text-blue-300 hover:bg-blue-500/25'
                }`}
              >
                <Sparkles size={12} />
                자동 담기
              </button>
            </div>
          </div>

          {autoAddNotice && (
            <div
              className={`text-[11px] font-medium ${
                isLight ? 'text-blue-700' : 'text-blue-300'
              }`}
            >
              {autoAddNotice}
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {items.length === 0 ? (
            <div
              className={`py-12 text-center text-xs space-y-1.5 ${
                isLight ? 'text-gray-500' : 'text-gray-400'
              }`}
            >
              <p className="font-medium">오늘({cart.selectedDate}) 퀴즈바구니가 비어 있습니다.</p>
              <p className="text-[11px] opacity-80">
                각 학생의 과제확인 또는 히스토리 Quiz 버튼에서 [바구니 담기]를 누르거나, 상단 [오늘 학생 자동 담기]를 이용해 보세요.
              </p>
            </div>
          ) : (
            items.map((item) => (
              <QuizCartRow
                key={item.id}
                item={item}
                studentName={cart.resolveStudentName(item.studentId)}
                state={{
                  checked: checkedIds.includes(item.id),
                  isLight,
                  disabled: isBatchRunning,
                }}
                actions={{
                  onToggleCheck: handleToggleOne,
                  onEdit: setEditingItem,
                  onRemove: cart.removeItem,
                }}
              />
            ))
          )}
        </div>

        <div
          className={`flex items-center justify-between gap-3 px-4 py-3 border-t text-xs ${
            isLight ? 'border-gray-200 bg-gray-50/70' : 'border-white/10 bg-white/[0.02]'
          }`}
        >
          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={addToTodayTest}
              disabled={isBatchRunning}
              onChange={(e) => handleToggleTodayTest(e.target.checked)}
              className="rounded accent-emerald-600"
            />
            <span>완료 시 오늘 테스트에 자동 추가</span>
          </label>

            <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className={`px-3 py-1.5 rounded-md border text-xs ${
                isLight ? 'border-gray-300 text-gray-700 hover:bg-gray-100' : 'border-gray-700 text-gray-300 hover:bg-gray-800'
              }`}
            >
              닫기
            </button>
            {!isBatchRunning && (
              <button
                type="button"
                disabled={selectedAllIds.length === 0 || isApplyingTestOnly}
                onClick={() => void handleApplyTodayTestOnly()}
                className={`px-3 py-1.5 rounded-md border text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5 ${
                  isLight
                    ? 'border-indigo-300 bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                    : 'border-indigo-500/40 bg-indigo-500/15 text-indigo-300 hover:bg-indigo-500/25'
                }`}
              >
                {isApplyingTestOnly ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <ClipboardPlus size={13} />
                )}
                테스트만 올리기 ({selectedAllIds.length}건)
              </button>
            )}
            {isBatchRunning ? (
              <button
                type="button"
                onClick={cart.cancelCartBatch}
                className="px-3.5 py-1.5 rounded-md bg-rose-600 text-white font-medium hover:bg-rose-700 flex items-center gap-1.5"
              >
                <Square size={12} />
                중단
              </button>
            ) : (
              <button
                type="button"
                disabled={selectedRunnableCount === 0 || isApplyingTestOnly}
                onClick={handleRunPrint}
                className="px-3.5 py-1.5 rounded-md bg-emerald-600 text-white font-medium hover:bg-emerald-700 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5"
              >
                <Printer size={13} />
                일괄 프린트 ({selectedRunnableCount}건)
              </button>
            )}
          </div>
        </div>
      </div>

      {editingItem && (() => {
        const editingStudent = students.find(
          (s) => (s.originalId || extractRealStudentId(s.id)) === editingItem.studentId
        );
        return (
        <QuizRequestModal
          isOpen={true}
          onClose={() => setEditingItem(null)}
          context={{
            studentId: editingItem.studentId,
            studentName: cart.resolveStudentName(editingItem.studentId),
            assignedBooks: filterActiveAssignedBooks(
              editingStudent?.assigned_books,
              editingStudent?.book_courses
            ),
            sources: [
              {
                key: 'review',
                label: editingItem.sourceLabel || '바구니 항목',
                homeworkText: `${editingItem.bookName} p.${editingItem.startPage}~${editingItem.endPage}`,
              },
            ],
            masterTextbooks,
            isLight,
            onApplyOverride: (applied) => {
              cart.updateItem(editingItem.id, {
                bookcode: applied.bookcode,
                bookName: applied.bookName,
                startPage: applied.startPage,
                endPage: applied.endPage,
                filtersJson: applied.filtersJson,
                status: 'pending',
                requestId: null,
                errorMessage: null,
              });
            },
          }}
          quizState={editDummyQuizState}
        />
        );
      })()}
    </div>,
    document.body
  );
}
