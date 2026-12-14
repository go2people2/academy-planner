'use client';

import { useCallback, useRef, useState } from 'react';
import { QUIZ_POLL_INTERVAL_MS, QUIZ_POLL_TIMEOUT_MS } from '@/lib/quizConstants';
import { QuizCartItem, loadQuizCart, saveQuizCart } from '@/lib/quizCartStorage';
import { getSavedQuizAddToTodayTest } from '@/lib/quizRequestParser';
import {
  TIMEOUT_MESSAGE,
  formatQuizFailureMessage,
  getAccessToken,
  getCurrentTeacherId,
  postQuizRequest,
} from './useQuizRequest';

interface UseQuizCartRunnerDeps {
  academyIdRef: React.MutableRefObject<string>;
  selectedDateRef: React.MutableRefObject<string>;
  itemsRef: React.MutableRefObject<QuizCartItem[]>;
  resolveStudentName: (studentId: string) => string;
  onSyncItemsForDate: (targetAcademyId: string, targetDate: string, updater: (prev: QuizCartItem[]) => QuizCartItem[]) => void;
  onItemCompletedTodayTest: (params: {
    targetAcademyId: string;
    targetDate: string;
    item: QuizCartItem;
    requestId: string;
  }) => Promise<void>;
}

const POLLABLE_STATUSES = new Set(['pending', 'processing']);
const RUNNABLE_STATUSES = new Set(['pending', 'failed', 'expired', 'timeout', 'error']);

async function pollSingleRequestOnce(
  requestId: string,
  token: string
): Promise<{ status?: string; errorMessage?: string | null } | null> {
  try {
    const res = await fetch(`/api/quiz-requests?id=${encodeURIComponent(requestId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const data = await res.json();
    return {
      status: data?.request?.status as string | undefined,
      errorMessage: data?.request?.error_message ?? null,
    };
  } catch {
    return null;
  }
}

export function useQuizCartRunner(deps: UseQuizCartRunnerDeps) {
  const {
    academyIdRef,
    selectedDateRef,
    itemsRef,
    resolveStudentName,
    onSyncItemsForDate,
    onItemCompletedTodayTest,
  } = deps;

  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const resumePollersRef = useRef<Map<string, ReturnType<typeof setInterval>>>(new Map());
  const cancelFlagRef = useRef(false);
  const runTokenRef = useRef(0);

  const stopAllCartPollers = useCallback(() => {
    cancelFlagRef.current = true;
    runTokenRef.current += 1;
    resumePollersRef.current.forEach((t) => clearInterval(t));
    resumePollersRef.current.clear();
    setIsBatchRunning(false);
  }, []);

  const updateCartItem = useCallback(
    (targetAcademyId: string, targetDate: string, itemId: string, patch: Partial<QuizCartItem>) => {
      if (academyIdRef.current !== targetAcademyId) return;
      onSyncItemsForDate(targetAcademyId, targetDate, (prev) =>
        prev.map((it) => (it.id === itemId ? { ...it, ...patch } : it))
      );
    },
    [academyIdRef, onSyncItemsForDate]
  );

  /** 새로고침 후 진행중(pending/processing) 상태이면서 requestId가 있는 바구니 항목의 폴링 재개 */
  const resumeInProgressItems = useCallback(
    (targetAcademyId: string, targetDate: string, loadedItems: QuizCartItem[]) => {
      if (!targetAcademyId || !targetDate) return;
      const inProgress = loadedItems.filter(
        (it) => Boolean(it.requestId) && POLLABLE_STATUSES.has(it.status)
      );
      if (inProgress.length === 0) return;

      void (async () => {
        const token = await getAccessToken();
        if (!token || academyIdRef.current !== targetAcademyId) return;

        for (const item of inProgress) {
          const reqId = item.requestId!;
          if (resumePollersRef.current.has(reqId)) continue;

          const createdMs = Date.parse(item.createdAt);
          const startedAt = Number.isFinite(createdMs) ? createdMs : Date.now();
          const stopThis = () => {
            const t = resumePollersRef.current.get(reqId);
            if (t) {
              clearInterval(t);
              resumePollersRef.current.delete(reqId);
            }
          };

          const tick = async () => {
            if (academyIdRef.current !== targetAcademyId) {
              stopThis();
              return;
            }
            if (Date.now() - startedAt >= QUIZ_POLL_TIMEOUT_MS) {
              stopThis();
              updateCartItem(targetAcademyId, targetDate, item.id, {
                status: 'timeout',
                errorMessage: TIMEOUT_MESSAGE,
              });
              return;
            }

            const polled = await pollSingleRequestOnce(reqId, token);
            if (!polled || academyIdRef.current !== targetAcademyId) return;

            if (polled.status === 'completed') {
              stopThis();
              updateCartItem(targetAcademyId, targetDate, item.id, {
                status: 'completed',
                errorMessage: null,
              });
              if (getSavedQuizAddToTodayTest(getCurrentTeacherId())) {
                await onItemCompletedTodayTest({
                  targetAcademyId,
                  targetDate,
                  item,
                  requestId: reqId,
                });
              }
            } else if (polled.status === 'failed') {
              stopThis();
              updateCartItem(targetAcademyId, targetDate, item.id, {
                status: 'failed',
                errorMessage: formatQuizFailureMessage(polled.errorMessage),
              });
            } else if (polled.status === 'expired') {
              stopThis();
              updateCartItem(targetAcademyId, targetDate, item.id, {
                status: 'expired',
                errorMessage: TIMEOUT_MESSAGE,
              });
            } else if (polled.status === 'processing') {
              updateCartItem(targetAcademyId, targetDate, item.id, {
                status: 'processing',
                errorMessage: null,
              });
            }
          };

          void tick();
          const timer = setInterval(() => {
            void tick();
          }, QUIZ_POLL_INTERVAL_MS);
          resumePollersRef.current.set(reqId, timer);
        }
      })();
    },
    [academyIdRef, onItemCompletedTodayTest, updateCartItem]
  );

  /** 바구니 내 미완료(대기/실패 등) 선택 항목만 순차 일괄 프린트 실행 */
  const runCartBatch = useCallback(
    async (targetIds: string[], opts: { addToTodayTest: boolean }) => {
      const targetAcademyId = academyIdRef.current;
      const targetDate = selectedDateRef.current;
      if (!targetAcademyId || !targetDate || isBatchRunning) return;

      const idSet = new Set(targetIds);
      const targets = itemsRef.current.filter(
        (it) => idSet.has(it.id) && RUNNABLE_STATUSES.has(it.status) && !it.requestId
          ? true
          : idSet.has(it.id) && RUNNABLE_STATUSES.has(it.status) && it.status !== 'pending'
            ? true
            : idSet.has(it.id) && it.status === 'pending' && !it.requestId
      );
      if (targets.length === 0) return;

      const myRunToken = ++runTokenRef.current;
      cancelFlagRef.current = false;
      setIsBatchRunning(true);

      const isAborted = () =>
        cancelFlagRef.current ||
        runTokenRef.current !== myRunToken ||
        academyIdRef.current !== targetAcademyId;

      try {
        const token = await getAccessToken();
        if (!token || isAborted()) {
          if (!token && academyIdRef.current === targetAcademyId) {
            targets.forEach((it) =>
              updateCartItem(targetAcademyId, targetDate, it.id, {
                status: 'error',
                errorMessage: '로그인 세션이 만료되었습니다. 새로고침 후 다시 시도해 주세요.',
              })
            );
          }
          return;
        }

        for (const item of targets) {
          if (isAborted()) break;

          updateCartItem(targetAcademyId, targetDate, item.id, {
            status: 'submitting',
            requestId: null,
            errorMessage: null,
          });

          const postRes = await postQuizRequest(token, {
            student_id: item.studentId,
            student_name: resolveStudentName(item.studentId),
            bookcode: item.bookcode,
            start_page: item.startPage,
            end_page: item.endPage,
            problem_count: item.problemCount,
            filters_json: item.filtersJson ?? null,
          });

          if (isAborted()) break;
          if (postRes.error || !postRes.id) {
            updateCartItem(targetAcademyId, targetDate, item.id, {
              status: 'error',
              errorMessage: postRes.error || '퀴즈 요청에 실패했습니다.',
            });
            continue;
          }

          const createdId = postRes.id;
          // 새로고침 후에도 폴링 재개가 가능하도록 requestId + pending을 즉시 localStorage에 영속 저장
          updateCartItem(targetAcademyId, targetDate, item.id, {
            status: 'pending',
            requestId: createdId,
            errorMessage: null,
          });

          const startedAt = Date.now();
          while (!isAborted()) {
            if (Date.now() - startedAt >= QUIZ_POLL_TIMEOUT_MS) {
              updateCartItem(targetAcademyId, targetDate, item.id, {
                status: 'timeout',
                errorMessage: TIMEOUT_MESSAGE,
              });
              break;
            }
            await new Promise((r) => setTimeout(r, QUIZ_POLL_INTERVAL_MS));
            if (isAborted()) break;

            const polled = await pollSingleRequestOnce(createdId, token);
            if (!polled || isAborted()) continue;

            if (polled.status === 'completed') {
              updateCartItem(targetAcademyId, targetDate, item.id, {
                status: 'completed',
                errorMessage: null,
              });
              if (opts.addToTodayTest) {
                await onItemCompletedTodayTest({
                  targetAcademyId,
                  targetDate,
                  item,
                  requestId: createdId,
                });
              }
              break;
            }
            if (polled.status === 'failed') {
              updateCartItem(targetAcademyId, targetDate, item.id, {
                status: 'failed',
                errorMessage: formatQuizFailureMessage(polled.errorMessage),
              });
              break;
            }
            if (polled.status === 'expired') {
              updateCartItem(targetAcademyId, targetDate, item.id, {
                status: 'expired',
                errorMessage: TIMEOUT_MESSAGE,
              });
              break;
            }
            if (polled.status === 'processing') {
              updateCartItem(targetAcademyId, targetDate, item.id, {
                status: 'processing',
                errorMessage: null,
              });
            }
          }
        }
      } finally {
        if (runTokenRef.current === myRunToken) {
          setIsBatchRunning(false);
        }
      }
    },
    [
      academyIdRef,
      isBatchRunning,
      itemsRef,
      onItemCompletedTodayTest,
      resolveStudentName,
      selectedDateRef,
      updateCartItem,
    ]
  );

  const cancelCartBatch = useCallback(() => {
    cancelFlagRef.current = true;
    setIsBatchRunning(false);
  }, []);

  return {
    isBatchRunning,
    runCartBatch,
    cancelCartBatch,
    resumeInProgressItems,
    stopAllCartPollers,
  };
}

export function updateStoredCartForDate(
  targetAcademyId: string,
  targetDate: string,
  updater: (prev: QuizCartItem[]) => QuizCartItem[]
): QuizCartItem[] {
  const current = loadQuizCart(targetAcademyId, targetDate);
  const next = updater(current);
  saveQuizCart(targetAcademyId, targetDate, next);
  return next;
}
