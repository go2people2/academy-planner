'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import {
  QUIZ_POLL_INTERVAL_MS,
  QUIZ_POLL_TIMEOUT_MS,
  QUIZ_BATCH_DISPATCH_MODE,
  QUIZ_BATCH_DISPATCH_INTERVAL_MS,
} from '@/lib/quizConstants';
import { BatchQuizTargetPayload, dedupeBatchTargets } from '@/lib/quizBatchPlanner';
import { formatQuizFailureMessage } from './useQuizRequest';

export type BatchRowRunStatus =
  | 'queued'
  | 'submitting'
  | 'pending'
  | 'processing'
  | 'completed'
  | 'failed'
  | 'timeout'
  | 'error'
  | 'cancelled'
  | 'skipped_duplicate';

export interface BatchRowProgress {
  status: BatchRowRunStatus;
  message: string;
}

const TIMEOUT_MSG =
  '호크마노트가 응답하지 않습니다. 호크마노트가 켜져 있는지 확인해 주세요.';
const BATCH_TIMEOUT_ABORT_MSG =
  '호크마노트가 응답하지 않아 남은 요청을 중단했습니다. 호크마노트가 켜져 있는지 확인한 뒤 [실패 건만 재요청]을 눌러 주세요.';

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchSingleStatus(
  id: string,
  token: string
): Promise<{ status?: string; error_message?: string | null } | null> {
  try {
    const res = await fetch(`/api/quiz-requests?id=${encodeURIComponent(id)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.request || null;
  } catch {
    return null;
  }
}

export function useBatchQuizRequest() {
  const [progressMap, setProgressMap] = useState<Record<string, BatchRowProgress>>({});
  const [isRunning, setIsRunning] = useState(false);
  const [globalNotice, setGlobalNotice] = useState<string | null>(null);
  const cancelledRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelledRef.current = true;
    };
  }, []);

  const updateRow = useCallback(
    (rowKey: string, status: BatchRowRunStatus, message: string) => {
      if (!mountedRef.current) return;
      setProgressMap((prev) => ({ ...prev, [rowKey]: { status, message } }));
    },
    []
  );

  const pollUntilDone = useCallback(
    async (
      item: BatchQuizTargetPayload,
      requestId: string,
      token: string,
      onCompleted?: (completedItem: BatchQuizTargetPayload) => Promise<void> | void
    ): Promise<BatchRowRunStatus> => {
      const startedAt = Date.now();
      while (mountedRef.current) {
        if (Date.now() - startedAt >= QUIZ_POLL_TIMEOUT_MS) {
          updateRow(item.rowKey, 'timeout', TIMEOUT_MSG);
          return 'timeout';
        }
        await delay(QUIZ_POLL_INTERVAL_MS);
        if (!mountedRef.current) return 'cancelled';

        const req = await fetchSingleStatus(requestId, token);
        if (!req) continue;

        if (req.status === 'completed') {
          updateRow(item.rowKey, 'completed', '호크마노트에서 인쇄 중');
          await onCompleted?.(item);
          return 'completed';
        }
        if (req.status === 'failed') {
          updateRow(item.rowKey, 'failed', formatQuizFailureMessage(req.error_message));
          return 'failed';
        }
        if (req.status === 'expired') {
          updateRow(item.rowKey, 'timeout', TIMEOUT_MSG);
          return 'timeout';
        }
        if (req.status === 'processing') {
          updateRow(item.rowKey, 'processing', '생성중...');
        }
      }
      return 'cancelled';
    },
    [updateRow]
  );

  const sendOneRequest = useCallback(
    async (
      item: BatchQuizTargetPayload,
      token: string
    ): Promise<{ id?: string; abortAll?: boolean }> => {
      updateRow(item.rowKey, 'submitting', '전송중...');
      try {
        const res = await fetch('/api/quiz-requests', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            student_id: item.studentId,
            student_name: item.studentName,
            bookcode: item.bookcode,
            start_page: item.startPage,
            end_page: item.endPage,
            problem_count: item.problemCount,
            filters_json: item.filtersJson ?? null,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          const errMsg = data?.error || '퀴즈 요청에 실패했습니다.';
          updateRow(item.rowKey, 'error', errMsg);
          if (res.status === 403 || res.status === 401) {
            setGlobalNotice(errMsg);
            return { abortAll: true };
          }
          return {};
        }
        const createdId = data?.request?.id as string | undefined;
        if (!createdId) {
          updateRow(item.rowKey, 'error', '요청 ID를 확인할 수 없습니다.');
          return {};
        }
        updateRow(item.rowKey, 'pending', '응답 대기중...');
        return { id: createdId };
      } catch {
        updateRow(item.rowKey, 'error', '네트워크 오류가 발생했습니다.');
        return {};
      }
    },
    [updateRow]
  );

  const runBatch = useCallback(
    async (
      targets: BatchQuizTargetPayload[],
      runOptions?: {
        onItemCompleted?: (completedItem: BatchQuizTargetPayload) => Promise<void> | void;
      }
    ) => {
      const { unique, skippedRowKeys } = dedupeBatchTargets(targets);
      if (unique.length === 0) return;

      cancelledRef.current = false;
      setIsRunning(true);
      setGlobalNotice(null);

      const initial: Record<string, BatchRowProgress> = {};
      for (const t of unique) {
        initial[t.rowKey] = { status: 'queued', message: '대기중' };
      }
      for (const k of skippedRowKeys) {
        initial[k] = { status: 'skipped_duplicate', message: '중복 제외됨' };
      }
      setProgressMap((prev) => ({ ...prev, ...initial }));

      const { data } = await supabase.auth.getSession();
      const token = data?.session?.access_token;
      if (!token) {
        setGlobalNotice('로그인 세션이 만료되었습니다. 새로고침 후 다시 시도해 주세요.');
        setIsRunning(false);
        return;
      }

      const bgPolls: Promise<BatchRowRunStatus>[] = [];

      for (let i = 0; i < unique.length; i++) {
        if (cancelledRef.current || !mountedRef.current) {
          for (let j = i; j < unique.length; j++) {
            updateRow(unique[j].rowKey, 'cancelled', '중단됨');
          }
          break;
        }

        const item = unique[i];
        const sent = await sendOneRequest(item, token);
        if (sent.abortAll) {
          for (let j = i + 1; j < unique.length; j++) {
            updateRow(unique[j].rowKey, 'cancelled', '중단됨');
          }
          break;
        }

        if (sent.id) {
          if (QUIZ_BATCH_DISPATCH_MODE === 'sequential_wait') {
            const finalStatus = await pollUntilDone(
              item,
              sent.id,
              token,
              runOptions?.onItemCompleted
            );
            if (finalStatus === 'timeout') {
              if (i < unique.length - 1) {
                setGlobalNotice(BATCH_TIMEOUT_ABORT_MSG);
                for (let j = i + 1; j < unique.length; j++) {
                  updateRow(unique[j].rowKey, 'cancelled', '중단됨');
                }
              }
              break;
            }
          } else {
            bgPolls.push(pollUntilDone(item, sent.id, token, runOptions?.onItemCompleted));
            if (i < unique.length - 1) {
              await delay(QUIZ_BATCH_DISPATCH_INTERVAL_MS);
            }
          }
        }
      }

      if (bgPolls.length > 0) {
        await Promise.all(bgPolls);
      }
      if (mountedRef.current) {
        setIsRunning(false);
      }
    },
    [pollUntilDone, sendOneRequest, updateRow]
  );

  const cancelRemaining = useCallback(() => {
    cancelledRef.current = true;
    setGlobalNotice('남은 요청을 중단했습니다. 이미 보낸 요청은 호크마노트에서 그대로 처리됩니다.');
  }, []);

  const resetAll = useCallback(() => {
    cancelledRef.current = true;
    setProgressMap({});
    setGlobalNotice(null);
    setIsRunning(false);
  }, []);

  return {
    progressMap,
    isRunning,
    globalNotice,
    runBatch,
    cancelRemaining,
    resetAll,
  };
}
