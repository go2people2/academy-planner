'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Student } from '@/types/dashboard';
import { supabase } from '@/lib/supabase';
import { QUIZ_POLL_INTERVAL_MS, QUIZ_POLL_TIMEOUT_MS } from '@/lib/quizConstants';
import { CatalogChapterMeta } from '@/lib/quizCatalogFilter';
import { appendQuizLineToTodayTest } from '@/lib/quizTodayTestHelper';
import {
  QuizCartItem,
  clearAllQuizCartStorage,
  loadQuizCart,
  saveQuizCart,
} from '@/lib/quizCartStorage';
import {
  QuizRequestItemStatus,
  QuizRequestUiStatus,
  QuizSubmitPayload,
  TIMEOUT_MESSAGE,
  formatQuizFailureMessage,
  getAccessToken,
  postQuizRequest,
} from './hooks/useQuizRequest';
import {
  updateStoredCartForDate,
  useQuizCartRunner,
} from './hooks/useQuizCartRunner';

export interface QuizCartProviderConfig {
  academyId: string;
  selectedDate: string;
  students: Student[];
  onSaveSession: (studentId: string, sessionData: Record<string, any>) => Promise<boolean>;
}

export interface SingleQuizSessionTarget {
  studentId: string;
  courseName?: string;
  movedToHour?: number | null;
  isPureMakeup?: boolean;
  currentTestText?: string;
}

export interface SingleQuizTodayTestMeta {
  bookcode: string;
  bookName: string;
  startPage: number;
  endPage: number;
  problemCount: number;
  sectionNames?: string[];
  chapterNames?: string[];
}

export interface SubmitSingleQuizParams {
  scopeKey: string;
  payload: QuizSubmitPayload;
  itemKey: string;
  itemLabel: string;
  sessionTarget: SingleQuizSessionTarget;
  todayTestMeta?: SingleQuizTodayTestMeta;
}

export interface SingleScopeStatus {
  status: QuizRequestUiStatus;
  message: string | null;
  requestId: string | null;
  itemStatuses: Record<string, QuizRequestItemStatus>;
}

export interface QuizCartContextValue {
  academyId: string;
  selectedDate: string;
  items: QuizCartItem[];
  addItem: (item: Omit<QuizCartItem, 'id' | 'status' | 'createdAt'>) => QuizCartItem;
  removeItem: (itemId: string) => void;
  updateItem: (itemId: string, patch: Partial<QuizCartItem>) => void;
  clearPendingItems: () => void;
  clearCart: () => void;
  applyItemsToTodayTestOnly: (
    itemIds: string[]
  ) => Promise<{ applied: number; alreadyExists: number }>;
  resolveStudentName: (studentId: string) => string;
  isBatchRunning: boolean;
  runCartBatch: (targetIds: string[], opts: { addToTodayTest: boolean }) => Promise<void>;
  cancelCartBatch: () => void;
  singleScopes: Record<string, SingleScopeStatus>;
  submitSingleQuiz: (params: SubmitSingleQuizParams) => Promise<void>;
  resetSingleScope: (scopeKey: string) => void;
}

const QuizCartContext = createContext<QuizCartContextValue | null>(null);

function buildSessionKey(t: {
  studentId: string;
  date: string;
  courseName: string;
  movedToHour: number | null;
  isPureMakeup: boolean;
}): string {
  return `${t.studentId}|${t.date}|${t.courseName}|${t.movedToHour ?? 'null'}|${t.isPureMakeup ? 'm' : 'r'}`;
}

function findStudentTestTextForDate(
  students: Student[],
  studentId: string,
  targetDate: string,
  courseName: string,
  isPureMakeup: boolean
): string {
  const st = students.find((s) => (s.originalId || s.id) === studentId || s.id === studentId);
  if (!st) return '';
  const log = (st.allLogs || []).find((l: any) => {
    const lDate = l.date || l.session_date;
    const lCourse = (l.course_name || '정규').trim();
    const lMakeup = l.is_pure_makeup === true;
    return lDate === targetDate && lCourse === courseName && lMakeup === isPureMakeup;
  });
  if (log) return String(log.test_id || (log as any).test_status || '');
  if (!isPureMakeup && courseName === '정규' && (st.todaySession?.date === targetDate || (st.todaySession as any)?.session_date === targetDate)) {
    return String(st.todaySession?.test_id || (st.todaySession as any)?.test_status || '');
  }
  return '';
}

export function QuizCartProvider({
  config,
  children,
}: {
  config: QuizCartProviderConfig;
  children: React.ReactNode;
}) {
  const { academyId, selectedDate, students, onSaveSession } = config;
  const [items, setItems] = useState<QuizCartItem[]>(() => loadQuizCart(academyId, selectedDate));
  const [singleScopes, setSingleScopes] = useState<Record<string, SingleScopeStatus>>({});

  const mountedRef = useRef(true);
  const pollersRef = useRef<Map<string, ReturnType<typeof setInterval>>>(new Map());
  const completedIdsRef = useRef<Set<string>>(new Set());
  const chapterCacheRef = useRef<Map<string, CatalogChapterMeta[]>>(new Map());
  const latestTestMapRef = useRef<Map<string, string>>(new Map());
  const studentsRef = useRef<Student[]>(students);
  const onSaveSessionRef = useRef(onSaveSession);
  const selectedDateRef = useRef(selectedDate);
  const academyIdRef = useRef(academyId);
  const itemsRef = useRef<QuizCartItem[]>(items);
  const lastAuthUserIdRef = useRef<string | null>(null);

  studentsRef.current = students;
  onSaveSessionRef.current = onSaveSession;
  selectedDateRef.current = selectedDate;
  academyIdRef.current = academyId;
  itemsRef.current = items;

  const stopSinglePollers = useCallback(() => {
    pollersRef.current.forEach((timer) => clearInterval(timer));
    pollersRef.current.clear();
  }, []);

  const resolveStudentName = useCallback(
    (studentId: string): string => {
      const found = studentsRef.current.find(
        (s) => (s.originalId || s.id) === studentId || s.id === studentId
      );
      return found?.name || '학생';
    },
    []
  );

  const onSyncItemsForDate = useCallback(
    (targetAcademyId: string, targetDate: string, updater: (prev: QuizCartItem[]) => QuizCartItem[]) => {
      if (academyIdRef.current !== targetAcademyId) return;
      if (selectedDateRef.current === targetDate) {
        setItems((prev) => {
          const next = updater(prev);
          saveQuizCart(targetAcademyId, targetDate, next);
          return next;
        });
      } else {
        updateStoredCartForDate(targetAcademyId, targetDate, updater);
      }
    },
    []
  );

  const onItemCompletedTodayTest = useCallback(
    async ({
      targetAcademyId,
      targetDate,
      item,
      requestId,
    }: {
      targetAcademyId: string;
      targetDate: string;
      item: QuizCartItem;
      requestId: string;
    }) => {
      if (academyIdRef.current !== targetAcademyId) return;
      if (completedIdsRef.current.has(requestId)) return;
      completedIdsRef.current.add(requestId);

      const courseName = (item.courseName || '정규').trim();
      const movedToHour = item.movedToHour ?? null;
      const isPureMakeup = Boolean(item.isPureMakeup);
      const sKey = buildSessionKey({
        studentId: item.studentId,
        date: targetDate,
        courseName,
        movedToHour,
        isPureMakeup,
      });
      const currentText =
        latestTestMapRef.current.get(sKey) ??
        findStudentTestTextForDate(studentsRef.current, item.studentId, targetDate, courseName, isPureMakeup);

      try {
        await appendQuizLineToTodayTest({
          bookcode: item.bookcode,
          bookName: item.bookName,
          startPage: item.startPage,
          endPage: item.endPage,
          problemCount: item.problemCount,
          sectionNames: item.filtersJson?.section_names,
          currentTestText: currentText,
          chapterCache: chapterCacheRef.current,
          onSaveTestText: async (nextText) => {
            if (academyIdRef.current !== targetAcademyId) return;
            latestTestMapRef.current.set(sKey, nextText);
            await onSaveSessionRef.current(item.studentId, {
              test_id: nextText,
              session_date: targetDate,
              course_name: courseName,
              moved_to_hour: movedToHour,
              is_pure_makeup: isPureMakeup,
            });
          },
        });
      } catch (err) {
        console.error('[QuizCartProvider] cart todayTest append error:', err);
      }
    },
    []
  );

  const {
    isBatchRunning,
    runCartBatch,
    cancelCartBatch,
    resumeInProgressItems,
    stopAllCartPollers,
  } = useQuizCartRunner({
    academyIdRef,
    selectedDateRef,
    itemsRef,
    resolveStudentName,
    onSyncItemsForDate,
    onItemCompletedTodayTest,
  });

  const stopAllPollers = useCallback(() => {
    stopSinglePollers();
    stopAllCartPollers();
  }, [stopSinglePollers, stopAllCartPollers]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopAllPollers();
    };
  }, [stopAllPollers]);

  // 학원(academyId) 전환 시 이전 학원 폴링 즉시 중단 (다른 academyId 항목 보호)
  const prevAcademyIdRef = useRef(academyId);
  useEffect(() => {
    if (prevAcademyIdRef.current && prevAcademyIdRef.current !== academyId) {
      stopAllPollers();
      setSingleScopes({});
      latestTestMapRef.current.clear();
    }
    prevAcademyIdRef.current = academyId;
  }, [academyId, stopAllPollers]);

  // 날짜 또는 학원 변경 시 해당 날짜 바구니 로드 + 진행중(requestId 보유) 항목 폴링 자동 재개
  useEffect(() => {
    const loaded = loadQuizCart(academyId, selectedDate);
    setItems(loaded);
    resumeInProgressItems(academyId, selectedDate, loaded);
  }, [academyId, selectedDate, resumeInProgressItems]);

  // 로그아웃 또는 계정 전환 감지 시 폴링 중단 및 정리
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      const nextUid = session?.user?.id ?? null;
      if (event === 'SIGNED_OUT') {
        clearAllQuizCartStorage();
        stopAllPollers();
        lastAuthUserIdRef.current = null;
        setItems([]);
        setSingleScopes({});
        return;
      }
      if (lastAuthUserIdRef.current && nextUid && lastAuthUserIdRef.current !== nextUid) {
        stopAllPollers();
        setSingleScopes({});
      }
      if (nextUid) lastAuthUserIdRef.current = nextUid;
    });
    return () => {
      data.subscription.unsubscribe();
    };
  }, [stopAllPollers]);

  const persistItems = useCallback(
    (updater: (prev: QuizCartItem[]) => QuizCartItem[]) => {
      setItems((prev) => {
        const next = updater(prev);
        saveQuizCart(academyId, selectedDate, next);
        return next;
      });
    },
    [academyId, selectedDate]
  );

  const addItem = useCallback(
    (input: Omit<QuizCartItem, 'id' | 'status' | 'createdAt'>): QuizCartItem => {
      const created: QuizCartItem = {
        ...input,
        id: `qc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        status: 'pending',
        createdAt: new Date().toISOString(),
      };
      persistItems((prev) => [...prev, created]);
      return created;
    },
    [persistItems]
  );

  const removeItem = useCallback(
    (itemId: string) => {
      persistItems((prev) => prev.filter((it) => it.id !== itemId));
    },
    [persistItems]
  );

  const updateItem = useCallback(
    (itemId: string, patch: Partial<QuizCartItem>) => {
      persistItems((prev) => prev.map((it) => (it.id === itemId ? { ...it, ...patch } : it)));
    },
    [persistItems]
  );

  const clearPendingItems = useCallback(() => {
    persistItems((prev) =>
      prev.filter(
        (it) =>
          it.status === 'completed' ||
          it.status === 'submitting' ||
          it.status === 'processing' ||
          (it.status === 'pending' && Boolean(it.requestId))
      )
    );
  }, [persistItems]);

  const clearCart = useCallback(() => {
    persistItems(() => []);
  }, [persistItems]);

  /** 프린트 없이 선택한 바구니 항목들을 현재 selectedDate의 학생 test_id에 순차 누적 반영 */
  const applyItemsToTodayTestOnly = useCallback(
    async (itemIds: string[]): Promise<{ applied: number; alreadyExists: number }> => {
      const targetAcademyId = academyIdRef.current;
      const targetDate = selectedDateRef.current;
      if (!targetAcademyId || !targetDate || itemIds.length === 0) {
        return { applied: 0, alreadyExists: 0 };
      }

      const idSet = new Set(itemIds);
      const selected = itemsRef.current.filter((it) => idSet.has(it.id));
      let applied = 0;
      let alreadyExists = 0;

      for (const item of selected) {
        if (academyIdRef.current !== targetAcademyId) break;
        const courseName = (item.courseName || '정규').trim();
        const movedToHour = item.movedToHour ?? null;
        const isPureMakeup = Boolean(item.isPureMakeup);
        const sKey = buildSessionKey({
          studentId: item.studentId,
          date: targetDate,
          courseName,
          movedToHour,
          isPureMakeup,
        });
        const currentText =
          latestTestMapRef.current.get(sKey) ??
          findStudentTestTextForDate(
            studentsRef.current,
            item.studentId,
            targetDate,
            courseName,
            isPureMakeup
          );

        const res = await appendQuizLineToTodayTest({
          bookcode: item.bookcode,
          bookName: item.bookName,
          startPage: item.startPage,
          endPage: item.endPage,
          problemCount: item.problemCount,
          sectionNames: item.filtersJson?.section_names,
          currentTestText: currentText,
          chapterCache: chapterCacheRef.current,
          onSaveTestText: async (nextText) => {
            if (academyIdRef.current !== targetAcademyId) return;
            latestTestMapRef.current.set(sKey, nextText);
            await onSaveSessionRef.current(item.studentId, {
              test_id: nextText,
              session_date: targetDate,
              course_name: courseName,
              moved_to_hour: movedToHour,
              is_pure_makeup: isPureMakeup,
            });
          },
        });

        if (res.appended) {
          applied += 1;
        } else {
          alreadyExists += 1;
        }
      }

      return { applied, alreadyExists };
    },
    []
  );

  const updateSingleScope = useCallback(
    (
      scopeKey: string,
      itemKey: string,
      itemLabel: string,
      nextStatus: QuizRequestUiStatus,
      nextMsg: string,
      nextReqId?: string | null
    ) => {
      if (!mountedRef.current) return;
      setSingleScopes((prev) => {
        const current = prev[scopeKey] || { status: 'idle', message: null, requestId: null, itemStatuses: {} };
        return {
          ...prev,
          [scopeKey]: {
            status: nextStatus,
            message: nextMsg,
            requestId: nextReqId !== undefined ? nextReqId : current.requestId,
            itemStatuses: {
              ...current.itemStatuses,
              [itemKey]: { key: itemKey, label: itemLabel, status: nextStatus, message: nextMsg },
            },
          },
        };
      });
    },
    []
  );

  const resetSingleScope = useCallback((scopeKey: string) => {
    setSingleScopes((prev) => {
      if (!(scopeKey in prev)) return prev;
      const next = { ...prev };
      delete next[scopeKey];
      return next;
    });
  }, []);

  const submitSingleQuiz = useCallback(
    async (params: SubmitSingleQuizParams) => {
      const { scopeKey, payload, itemKey, itemLabel, sessionTarget, todayTestMeta } = params;
      const targetAcademyId = academyIdRef.current;
      const targetDate = selectedDateRef.current;
      const courseName = (sessionTarget.courseName || '정규').trim();
      const movedToHour = sessionTarget.movedToHour ?? null;
      const isPureMakeup = Boolean(sessionTarget.isPureMakeup);

      updateSingleScope(scopeKey, itemKey, itemLabel, 'submitting', '요청 전송 중...', null);

      try {
        const token = await getAccessToken();
        if (!token) {
          updateSingleScope(scopeKey, itemKey, itemLabel, 'error', '로그인 세션이 만료되었습니다. 새로고침 후 다시 시도해 주세요.');
          return;
        }

        const result = await postQuizRequest(token, payload);
        if (result.error || !result.id) {
          updateSingleScope(scopeKey, itemKey, itemLabel, 'error', result.error || '퀴즈 요청에 실패했습니다.');
          return;
        }

        const createdId = result.id;
        updateSingleScope(scopeKey, itemKey, itemLabel, 'pending', '호크마노트 응답 대기 중...', createdId);

        const startedAt = Date.now();
        const stopThis = () => {
          const t = pollersRef.current.get(createdId);
          if (t) {
            clearInterval(t);
            pollersRef.current.delete(createdId);
          }
        };

        const tick = async () => {
          if (!mountedRef.current || academyIdRef.current !== targetAcademyId) {
            stopThis();
            return;
          }
          if (Date.now() - startedAt >= QUIZ_POLL_TIMEOUT_MS) {
            stopThis();
            updateSingleScope(scopeKey, itemKey, itemLabel, 'timeout', TIMEOUT_MESSAGE);
            return;
          }
          try {
            const res = await fetch(`/api/quiz-requests?id=${encodeURIComponent(createdId)}`, {
              headers: { Authorization: `Bearer ${token}` },
            });
            if (!res.ok || !mountedRef.current) return;
            const data = await res.json();
            const nextStatus = data?.request?.status as string | undefined;

            if (nextStatus === 'completed') {
              stopThis();
              updateSingleScope(scopeKey, itemKey, itemLabel, 'completed', '호크마노트에서 인쇄 중');
              if (todayTestMeta && !completedIdsRef.current.has(createdId)) {
                completedIdsRef.current.add(createdId);
                const sKey = buildSessionKey({
                  studentId: sessionTarget.studentId,
                  date: targetDate,
                  courseName,
                  movedToHour,
                  isPureMakeup,
                });
                const currentText =
                  latestTestMapRef.current.get(sKey) ??
                  (findStudentTestTextForDate(studentsRef.current, sessionTarget.studentId, targetDate, courseName, isPureMakeup) ||
                    sessionTarget.currentTestText ||
                    '');
                try {
                  await appendQuizLineToTodayTest({
                    ...todayTestMeta,
                    currentTestText: currentText,
                    chapterCache: chapterCacheRef.current,
                    onSaveTestText: async (nextText) => {
                      latestTestMapRef.current.set(sKey, nextText);
                      await onSaveSessionRef.current(sessionTarget.studentId, {
                        test_id: nextText,
                        session_date: targetDate,
                        course_name: courseName,
                        moved_to_hour: movedToHour,
                        is_pure_makeup: isPureMakeup,
                      });
                    },
                  });
                } catch (err) {
                  console.error('[QuizCartProvider] todayTest append error:', err);
                }
              }
            } else if (nextStatus === 'failed') {
              stopThis();
              updateSingleScope(scopeKey, itemKey, itemLabel, 'failed', formatQuizFailureMessage(data?.request?.error_message));
            } else if (nextStatus === 'expired') {
              stopThis();
              updateSingleScope(scopeKey, itemKey, itemLabel, 'expired', TIMEOUT_MESSAGE);
            } else if (nextStatus === 'processing') {
              updateSingleScope(scopeKey, itemKey, itemLabel, 'processing', '호크마노트에서 퀴즈 PDF 생성 중...');
            }
          } catch {
            // 일시적 네트워크 오류는 다음 폴링에서 재시도
          }
        };

        const timer = setInterval(() => {
          void tick();
        }, QUIZ_POLL_INTERVAL_MS);
        pollersRef.current.set(createdId, timer);
      } catch {
        updateSingleScope(scopeKey, itemKey, itemLabel, 'error', '네트워크 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.');
      }
    },
    [updateSingleScope]
  );

  const value = useMemo<QuizCartContextValue>(
    () => ({
      academyId,
      selectedDate,
      items,
      addItem,
      removeItem,
      updateItem,
      clearPendingItems,
      clearCart,
      applyItemsToTodayTestOnly,
      resolveStudentName,
      isBatchRunning,
      runCartBatch,
      cancelCartBatch,
      singleScopes,
      submitSingleQuiz,
      resetSingleScope,
    }),
    [
      academyId,
      selectedDate,
      items,
      addItem,
      removeItem,
      updateItem,
      clearPendingItems,
      clearCart,
      applyItemsToTodayTestOnly,
      resolveStudentName,
      isBatchRunning,
      runCartBatch,
      cancelCartBatch,
      singleScopes,
      submitSingleQuiz,
      resetSingleScope,
    ]
  );

  return <QuizCartContext.Provider value={value}>{children}</QuizCartContext.Provider>;
}

export function useQuizCartOptional(): QuizCartContextValue | null {
  return useContext(QuizCartContext);
}
