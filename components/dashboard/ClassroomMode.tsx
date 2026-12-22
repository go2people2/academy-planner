'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  X, Check, Clock, AlertCircle, 
  User, UserCheck, UserPlus, Zap, Copy,
  ArrowLeft, LogOut, MoreHorizontal, CalendarClock, RotateCcw,
  Plus
} from 'lucide-react';
import { Student } from '@/types/dashboard';
import { getTodayStr, getDayOfWeek } from '@/lib/utils';
import { ATTENDANCE_STATUS } from '@/lib/sessionFieldMap';
import { scheduleValueToMinutes, scheduleValueToTimeInput, timeInputToScheduleValue } from '@/lib/scheduleTime';
import { useClassroomTimers } from './useClassroomTimers';
import { getLiveCardAttendanceReason } from './utils/classroomReasonHelper';

export interface ClassroomModeProps {
  students: Student[];
  onSave: (id: string, data: any) => Promise<boolean>;
  onClose: () => void;
  selectedDate: string;
  academyInfo?: any;
  selectedTeacherId?: string;
  isLight?: boolean;
}

const TIMER_THEMES = [
  { text: 'text-indigo-400', bg: 'bg-indigo-600', border: 'border-indigo-500', ring: 'ring-indigo-500/30', glow: 'shadow-indigo-500/20' },
  { text: 'text-emerald-400', bg: 'bg-emerald-600', border: 'border-emerald-500', ring: 'ring-emerald-500/30', glow: 'shadow-emerald-500/20' },
  { text: 'text-rose-400', bg: 'bg-rose-600', border: 'border-rose-500', ring: 'ring-rose-500/30', glow: 'shadow-rose-500/20' },
  { text: 'text-cyan-400', bg: 'bg-cyan-600', border: 'border-cyan-500', ring: 'ring-cyan-500/30', glow: 'shadow-cyan-500/20' },
  { text: 'text-amber-400', bg: 'bg-amber-600', border: 'border-amber-500', ring: 'ring-amber-500/30', glow: 'shadow-amber-500/20' },
  { text: 'text-purple-400', bg: 'bg-purple-600', border: 'border-purple-500', ring: 'ring-purple-500/30', glow: 'shadow-purple-500/20' },
];

const getTimerTheme = (index: number) => TIMER_THEMES[index % TIMER_THEMES.length];

import { useClassroomModeState } from './hooks/useClassroomModeState';

export default function ClassroomMode({ students, onSave, onClose, selectedDate, academyInfo, selectedTeacherId, isLight = false }: ClassroomModeProps) {
  const {
    currentTime,
    activeTab,
    setActiveTab,
    activeStudent,
    setActiveStudent,
    isTimeShiftOpen,
    setIsTimeShiftOpen,
    collapsedHours,
    setCollapsedHours,
    selectedIds,
    setSelectedIds,
    settings,
    timerPresets,
    isPm,
    setIsPm,
    baseH,
    baseM,
    getStudentHour,
    getElapsedMinutesForHour,
    localSave,
  } = useClassroomModeState({
    students,
    onSave,
    onClose,
    selectedDate,
    academyInfo,
  });

  // 💡 분리된 동적 타이머 전용 커스텀 훅 연동
  const {
    activeTimers,
    studentTimerMap,
    selectedDuration,
    setSelectedDuration,
    customDurationInput,
    setCustomDurationInput,
    handleStartTimer,
    handleAssignToTimer,
    handleStopTimer,
  } = useClassroomTimers(students, onSave, timerPresets);

  const handleFinishHour = async (hour: number) => {
    const studentsToMark = allTodayStudents.filter(s => {
      const sHour = getStudentHour(s);
      const status = s.todaySession?.attendance_status || ATTENDANCE_STATUS.BEFORE;
      return sHour === hour && (status === ATTENDANCE_STATUS.BEFORE || status === ATTENDANCE_STATUS.SUPPLEMENT);
    });
    if (studentsToMark.length === 0) return;
    const confirmMsg = `${hour === 999 ? '보강/기타' : (hour >= 12 ? (hour === 12 ? '오후 12' : `오후 ${hour-12}`) : `오전 ${hour}`)}시 수업 미출석 학생 ${studentsToMark.length}명을 결석 처리하시겠습니까?`;
    if (confirm(confirmMsg)) {
      for (const s of studentsToMark) {
        await localSave(s, { attendance_status: ATTENDANCE_STATUS.ABSENT });
      }
      setCollapsedHours(prev => ({ ...prev, [hour]: true }));
    }
  };

  const handleResetHour = async (hour: number) => {
    const studentsToReset = allTodayStudents.filter(s => getStudentHour(s) === hour);
    if (studentsToReset.length === 0) return;
    const confirmMsg = `${hour === 999 ? '보강/기타' : (hour >= 12 ? (hour === 12 ? '오후 12' : `오후 ${hour-12}`) : `오전 ${hour}`)}시 수업 모든 학생(${studentsToReset.length}명)의 출결 상태를 초기화하시겠습니까?`;
    if (confirm(confirmMsg)) { for (const s of studentsToReset) { await localSave(s, { attendance_status: ATTENDANCE_STATUS.BEFORE }); } }
  };

  const allTodayStudents = useMemo(() => {
    const day = getDayOfWeek(selectedDate);
    const expandedResult: any[] = [];

    const uniqueOriginalStudents = new Map<string, any>();
    students.forEach((s: any) => {
      const realId = s.originalId || s.id;
      if (!uniqueOriginalStudents.has(realId) || s.__courseType === 'regular') {
        uniqueOriginalStudents.set(realId, s);
      }
    });

    Array.from(uniqueOriginalStudents.values()).forEach(s => {
      if (s.is_deleted) return;

      // 💡 [입학/등록일자 원천 차단] 신규생의 입학/등록일자(registration_date || created_at) 이전 날짜인 경우 라이브모드 카드에서 제외!!
      const regDateRaw = s.registration_date || s.created_at;
      if (regDateRaw) {
        const regDateStr = regDateRaw.slice(0, 10);
        if (regDateStr && regDateStr > selectedDate) return;
      }

      const session = s.todaySession;
      if (session) {
        const sDate = session.date || session.session_date;
        if (sDate && sDate !== selectedDate) return;
      }
      
      const status = session?.attendance_status || ATTENDANCE_STATUS.BEFORE;
      if (status.startsWith(ATTENDANCE_STATUS.EXCLUDED)) return;

      const regHours = s.day_schedules?.[day] || [];
      const hasRegularSession = regHours.length > 0;

      const rawElective = s.book_courses?.['__elective_courses'];
      const activeElectives: any[] = [];
      const seenCourseKeys = new Set<string>();

      if (rawElective) {
        try {
          let courses = [];
          if (typeof rawElective === 'string') {
            courses = JSON.parse(rawElective);
          } else if (Array.isArray(rawElective)) {
            courses = rawElective;
          }
          if (Array.isArray(courses)) {
            courses.forEach((c: any) => {
              if (!c) return;
              const cKey = c.id || c.subject?.trim() || JSON.stringify(c);
              if (seenCourseKeys.has(cKey)) return;

              const hasDay = c.days && (
                Array.isArray(c.days) 
                  ? c.days.some((d: any) => typeof d === 'string' && d.trim() === day)
                  : (typeof c.days === 'string' && c.days.includes(day))
              );
              if (hasDay) {
                seenCourseKeys.add(cKey);
                activeElectives.push(c);
              }
            });
          }
        } catch (e) {}
      }

      const todayLogs = (s.allLogs || []).filter((l: any) => (l.date || l.session_date) === selectedDate);
      const isLogMakeup = (log: any) => log?.is_pure_makeup === true;
      const movedRegularLog = todayLogs.find((l: any) => (l.course_name === '정규' || !l.course_name) && !isLogMakeup(l) && l.moved_to_hour !== null && l.moved_to_hour !== undefined && l.moved_to_hour > 0);
      const regularSession = movedRegularLog || todayLogs.find((l: any) => (l.course_name === '정규' || !l.course_name) && !isLogMakeup(l));
      const hasRegularClassSession = hasRegularSession || !!movedRegularLog;
      const rawMakeupLogs = todayLogs.filter((l: any) => isLogMakeup(l));

      // 💡 [새로고침 중복 차단] 동일 학생/날짜 보강 세션 중 가장 최신의 1개 보강 세션만 카드 채택!
      const uniqueMakeupMap = new Map<string, any>();
      rawMakeupLogs.forEach((mLog: any) => {
        const key = `${s.originalId || s.id}_${mLog.course_name || '정규'}_${mLog.id || mLog.moved_to_hour}`;
        uniqueMakeupMap.set(key, mLog);
      });
      const makeupLogs = Array.from(uniqueMakeupMap.values());

      // 1. 정규 수업 카드 (정규 등원일이거나 당일 정규 시간이동 로그가 있는 경우)
      if (hasRegularClassSession) {
        const activeSession = regularSession || {
          ...(s.todaySession || {}),
          id: regularSession ? (regularSession as any).id : 'temp',
          date: selectedDate,
          status: regularSession ? (regularSession as any).status || 'none' : 'none',
          attendance_status: regularSession ? (regularSession as any).attendance_status || ATTENDANCE_STATUS.BEFORE : ATTENDANCE_STATUS.BEFORE,
          course_name: '정규',
          moved_to_hour: regularSession ? (regularSession as any).moved_to_hour : (s.todaySession?.moved_to_hour ?? null)
        };

        const regCard = {
          ...s,
          __courseType: 'regular',
          todaySession: activeSession
        };

        const regHour = getStudentHour(regCard);
        const sRealId = s.originalId || s.id;
        if (!expandedResult.some(c => (c.originalId || c.id) === sRealId && getStudentHour(c) === regHour)) {
          expandedResult.push(regCard);
        }
      }

      // 2. 보강 수업 카드들 (독립 등록된 보강인 경우만 별도 카드 생성, 정규 수업 시간이동은 정규 카드 이동으로 처리)
      makeupLogs.forEach((mLog: any) => {
        const makeupHour = mLog.moved_to_hour;
        const sessionId = mLog.id || mLog.created_at || makeupHour;
        const makeupCardId = `${s.originalId || s.id}_makeup_${sessionId}`;

        const isPureMakeup = isLogMakeup(mLog);
        if (hasRegularSession && !isPureMakeup) return;

        const mCard = {
          ...s,
          id: makeupCardId,
          originalId: s.originalId || s.id,
          courseName: mLog.course_name || '정규',
          __courseType: 'makeup',
          isMakeupRow: true,
          todaySession: mLog
        };

        if (!expandedResult.some(c => c.id === makeupCardId)) {
          expandedResult.push(mCard);
        }
      });

      // 3. 선택과목/특강 카드
      activeElectives.forEach((c: any, cIdx: number) => {
        const courseSubject = c.subject?.trim() || '특강';
        const electiveLog = todayLogs.find((l: any) => l.course_name === courseSubject && !isLogMakeup(l));
        const specialId = `${s.id}_special_${c.id || courseSubject}_${cIdx}`;
        
        expandedResult.push({
          ...s,
          id: specialId,
          originalId: s.id,
          __courseType: 'elective',
          __courseSubject: courseSubject,
          electiveCourse: c,
          todaySession: electiveLog || null
        });
      });

      // 4. 정규 등원일이 아니지만 보강만 있는 학생 (정규 카드/특강 카드가 없는 경우)
      if (!hasRegularSession && activeElectives.length === 0 && makeupLogs.length === 0 && (status.startsWith(ATTENDANCE_STATUS.SUPPLEMENT) || session)) {
        const isMakeupSession = session ? isLogMakeup(session) : false;
        expandedResult.push({
          ...s,
          courseName: session?.course_name || '정규',
          __courseType: isMakeupSession ? 'makeup' : 'regular',
          todaySession: session
        });
      }
    });

    return expandedResult.filter(s => {
      if (selectedTeacherId && selectedTeacherId !== 'All' && s.teacher_id !== selectedTeacherId) return false;
      const studentHour = getStudentHour(s);
      
      // 스케줄이 아예 없는 학생은 라이브 방에 들어가지 않습니다.
      if (studentHour === 999) return false;

      return true;
    }).sort((a, b) => {
      if (activeTab === 'timer') {
        const timerA = studentTimerMap[a.id] || 9999999999999;
        const timerB = studentTimerMap[b.id] || 9999999999999;
        if (timerA !== timerB) return timerA - timerB;
      }
      const timeA = getStudentHour(a);
      const timeB = getStudentHour(b);
      if (timeA !== timeB) return timeA - timeB;
      return a.name.localeCompare(b.name, 'ko');
    });
  }, [students, selectedTeacherId, studentTimerMap, activeTab, baseH, selectedDate]);

  const stats = useMemo(() => {
    return {
      total: allTodayStudents.length,
      attended: allTodayStudents.filter(s => s.todaySession?.attendance_status?.startsWith(ATTENDANCE_STATUS.PRESENT)).length,
      late: allTodayStudents.filter(s => s.todaySession?.attendance_status?.startsWith(ATTENDANCE_STATUS.LATE)).length,
      absent: allTodayStudents.filter(s => s.todaySession?.attendance_status?.startsWith(ATTENDANCE_STATUS.ABSENT)).length,
      pending: allTodayStudents.filter(s => {
        const stat = s.todaySession?.attendance_status || ATTENDANCE_STATUS.BEFORE;
        const h = getStudentHour(s);
        const studentElapsed = getElapsedMinutesForHour(h);
        const isDetermined = [ATTENDANCE_STATUS.PRESENT, ATTENDANCE_STATUS.LATE, ATTENDANCE_STATUS.ABSENT].some(st => stat.startsWith(st));
        const hasMovedHour = s.todaySession?.moved_to_hour !== undefined && s.todaySession?.moved_to_hour !== null;
        const isSupplementWait = stat === ATTENDANCE_STATUS.SUPPLEMENT && !hasMovedHour;
        return !isDetermined && !isSupplementWait && studentElapsed >= (settings.alert_threshold || 15);
      }).length,
      upcoming: allTodayStudents.filter(s => {
        const stat = s.todaySession?.attendance_status || ATTENDANCE_STATUS.BEFORE;
        const h = getStudentHour(s);
        const studentElapsed = getElapsedMinutesForHour(h);
        return studentElapsed < 0 && stat === ATTENDANCE_STATUS.BEFORE;
      }).length
    };
  }, [allTodayStudents, currentTime, settings.alert_threshold]);

  const handleCardClick = async (student: any) => {
    const status = student.todaySession?.attendance_status || ATTENDANCE_STATUS.BEFORE;
    
    // 💡 기존 moved_to_hour 또는 status 내 시각 정보 보존
    let mHour = student.todaySession?.moved_to_hour;
    if ((mHour === undefined || mHour === null) && status.includes(':')) {
      const match = status.match(/(\d{1,2}):/);
      if (match) {
        let val = parseInt(match[1], 10);
        if (!isNaN(val) && val < 24) {
          if (val < 10) val += 12;
          mHour = val;
        }
      }
    }

    const isPendingMakeup = status.startsWith(ATTENDANCE_STATUS.SUPPLEMENT) || student.__courseType === 'makeup' || (student.todaySession && student.todaySession.moved_to_hour !== undefined && student.todaySession.moved_to_hour !== null);
    if (status === ATTENDANCE_STATUS.BEFORE || (isPendingMakeup && !status.startsWith(ATTENDANCE_STATUS.PRESENT))) {
      await localSave(student, { 
        attendance_status: ATTENDANCE_STATUS.PRESENT,
        ...(mHour !== undefined && mHour !== null ? { moved_to_hour: mHour } : {})
      });
      return;
    }
 
    if (activeStudent?.id === student.id && activeStudent?.__courseType === student.__courseType) { 
      setActiveStudent(null); 
      return; 
    }
    setActiveStudent(student);
    setIsTimeShiftOpen(false);
  };
 
  const handleToggleSelect = (id: string) => {
    setSelectedIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]);
  };
 
  const handleQuickAction = async (student: any, status: string | null) => {
    let finalStatus = status || ATTENDANCE_STATUS.BEFORE;
    const currentMovedHour = student.todaySession?.moved_to_hour;
    
    if (finalStatus === ATTENDANCE_STATUS.BEFORE) {
      if (currentMovedHour !== undefined && currentMovedHour !== null) {
        const day = getDayOfWeek(selectedDate);
        const regularHours = student.day_schedules?.[day] || [];
        const isOriginalRegularHour = (() => {
          if (regularHours.length === 0) return false;
          const firstVal = regularHours[0];
          let h = firstVal >= 100 ? Math.floor(firstVal / 100) : firstVal;
          if (h <= 12) h += 12;
          return h === currentMovedHour;
        })();

        if (isOriginalRegularHour) {
          await localSave(student, { 
            attendance_status: ATTENDANCE_STATUS.BEFORE, 
            moved_to_hour: null,
            attendance_reason: null
          });
          setActiveStudent(null);
          setIsTimeShiftOpen(false);
          return;
        } else {
          finalStatus = `${ATTENDANCE_STATUS.SUPPLEMENT}:${String(currentMovedHour).padStart(2, '0')}:00`;
        }
      }
    }
    
    await localSave(student, { 
      attendance_status: finalStatus,
      ...(currentMovedHour !== undefined && currentMovedHour !== null ? { moved_to_hour: currentMovedHour } : {})
    });
    setActiveStudent(null);
    setIsTimeShiftOpen(false);
  };

  const handleTimeShift = async (student: any, timeVal: number | null) => {
    const day = getDayOfWeek(selectedDate);
    const isMakeup = student.__courseType === 'makeup' || student.todaySession?.is_pure_makeup === true || String(student.id || '').includes('_makeup_');

    const isElective = student.__courseType === 'elective' || student.isSpecialClass;
    const courseName = isElective
      ? (student.courseName || student.electiveCourse?.subject || student.__courseSubject || '선택과목')
      : (student.courseName || student.todaySession?.course_name || '정규');

    if (timeVal === null) {
      const currentStatus = student.todaySession?.attendance_status || '';
      const finalStatus = (currentStatus === '보강' || currentStatus.startsWith('보강:')) 
        ? ATTENDANCE_STATUS.BEFORE 
        : currentStatus;
      await localSave(student, { 
        course_name: courseName,
        moved_to_hour: null, 
        attendance_status: finalStatus,
        attendance_reason: null,
        is_pure_makeup: false
      });
      setActiveStudent(null);
      setIsTimeShiftOpen(false);
      return;
    }

    const clickMinutes = scheduleValueToMinutes(timeVal);

    // 💡 [원래 시간표 수업 판별] 정규 다중 시간 및 선택과목(특강) 시간표 완벽 일치 판정
    const isOriginalScheduledHour = !isMakeup && (() => {
      if (clickMinutes === null) return false;

      // 1. 선택과목인 경우: __elective_courses에서 과목, 요일, 시간 일치 검사
      if (student.__courseType === 'elective' || student.isSpecialClass) {
        const rawElective = student.book_courses?.['__elective_courses'];
        if (!rawElective) return false;
        try {
          const parsed = typeof rawElective === 'string' ? JSON.parse(rawElective) : rawElective;
          if (!Array.isArray(parsed)) return false;
          const currentSubject = student.courseName || student.electiveCourse?.subject || student.todaySession?.course_name;
          return parsed.some((c: any) => {
            if (!c) return false;
            const cSub = c.subject || c.course_name || c.name;
            if (currentSubject && cSub !== currentSubject) return false;
            const days = c.days;
            const matchesDay = days && (
              Array.isArray(days)
                ? days.some((d: any) => typeof d === 'string' && d.trim() === day)
                : (typeof days === 'string' && days.includes(day))
            );
            if (!matchesDay) return false;

            const electiveHours = (c.schedules && Array.isArray(c.schedules[day]) && c.schedules[day].length > 0)
              ? c.schedules[day].map((h: any) => scheduleValueToMinutes(h))
              : (Array.isArray(c.hours) && c.hours.length > 0 ? c.hours.map((h: any) => scheduleValueToMinutes(h)) : (c.time ? [scheduleValueToMinutes(c.time)] : []));

            return electiveHours.some((em: number | null) => em !== null && em === clickMinutes);
          });
        } catch (e) {
          return false;
        }
      }

      // 2. 정규 수업인 경우: day_schedules[day]의 시작 시간(첫 번째 시간)과 일치 검사
      const regSched = student.day_schedules?.[day];
      const regularStartMin = (Array.isArray(regSched) && regSched.length > 0) ? scheduleValueToMinutes(regSched[0]) : null;
      return regularStartMin !== null && regularStartMin === clickMinutes;
    })();

    if (isOriginalScheduledHour) {
      const currentStatus = student.todaySession?.attendance_status || '';
      const finalStatus = (currentStatus === '보강' || currentStatus.startsWith('보강:')) 
        ? ATTENDANCE_STATUS.BEFORE 
        : currentStatus;
      await localSave(student, { 
        course_name: courseName,
        moved_to_hour: null, 
        attendance_status: finalStatus,
        attendance_reason: null,
        is_pure_makeup: false
      });
    } else {
      const isPureMakeupDay = student.__courseType === 'makeup' || (!student.isScheduledToday && student.todaySession?.attendance_status?.startsWith('보강'));
      const timeStr = scheduleValueToTimeInput(timeVal) || '17:00';
      
      const newAttStatus = isPureMakeupDay 
        ? `보강:${timeStr}` 
        : (student.todaySession?.attendance_status && !student.todaySession.attendance_status.startsWith('보강') ? student.todaySession.attendance_status : ATTENDANCE_STATUS.BEFORE);

      await localSave(student, { 
        course_name: courseName,
        moved_to_hour: timeVal, 
        attendance_status: newAttStatus, 
        attendance_reason: '시간 변경',
        is_pure_makeup: isMakeup ? true : false
      });
    }
    setActiveStudent(null);
    setIsTimeShiftOpen(false);
  };

  const copyToClipboard = () => {
    const currentHour = currentTime.getHours();
    const absents = allTodayStudents.filter(s => {
      const stat = s.todaySession?.attendance_status || ATTENDANCE_STATUS.BEFORE;
      const h = getStudentHour(s);
      const isAttended = stat.startsWith(ATTENDANCE_STATUS.PRESENT) || stat.startsWith(ATTENDANCE_STATUS.LATE) || stat.startsWith(ATTENDANCE_STATUS.ABSENT);
      return (h === 999 || h <= currentHour) && !isAttended;
    });
    const msg = absents.length === 0 ? "현재 타임에 미등원 학생이 없습니다." : `${absents.map(s => s.name).join(', ')} 학생이 아직 등원 전입니다. 연락부탁드립니다.`;
    navigator.clipboard.writeText(msg);
    alert('데스크 전달 메시지가 복사되었습니다.');
  };

  return (
    <motion.div 
      initial={{ opacity: 0 }} 
      animate={{ opacity: 1 }} 
      exit={{ opacity: 0 }} 
      className={`fixed inset-0 z-[200] flex flex-col p-6 overflow-hidden text-center ${
        isLight ? 'bg-[#f8f9fa] text-[#0f172a]' : 'bg-[#050505] text-white'
      }`}
    >
      <div className="flex items-center justify-between mb-6 gap-6 shrink-0">
        <div className="flex items-center gap-6">
          <div className="flex items-center gap-4">
            <div className={`w-12 h-12 rounded-xl flex items-center justify-center shadow-lg ${
              isLight ? 'bg-blue-600 text-white shadow-blue-500/20' : 'bg-blue-600 text-white shadow-blue-500/30'
            }`}>
              <Zap size={24} />
            </div>
            <div className="hidden sm:block text-left">
              <h2 className={`text-xl font-bold uppercase tracking-tight leading-none ${isLight ? 'text-[#0f172a]' : 'text-white'}`}>
                LIVE
              </h2>
              <div className={`flex items-center gap-1.5 mt-1 font-bold text-[11px] ${isLight ? 'text-blue-700' : 'text-blue-400'}`}>
                <Clock size={12} /> {currentTime.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}
              </div>
            </div>
          </div>
          <div className={`flex p-1 rounded-xl border ${isLight ? 'bg-white border-[#e3e2e0] shadow-xs' : 'bg-white/5 border-white/10'}`}>
            <button 
              onClick={() => setActiveTab('attendance')} 
              className={`flex items-center gap-2 px-5 py-2 rounded-lg text-xs font-bold uppercase tracking-wider transition-all ${
                activeTab === 'attendance' 
                  ? 'bg-blue-600 text-white shadow-md' 
                  : (isLight ? 'text-gray-600 hover:text-black' : 'text-gray-500 hover:text-white')
              }`}
            >
              <UserCheck size={14} /> <span>출석체크</span>
            </button>
            <button 
              onClick={() => setActiveTab('timer')} 
              className={`flex items-center gap-2 px-5 py-2 rounded-lg text-xs font-bold uppercase tracking-wider transition-all ${
                activeTab === 'timer' 
                  ? 'bg-indigo-600 text-white shadow-md' 
                  : (isLight ? 'text-gray-600 hover:text-black' : 'text-gray-500 hover:text-white')
              }`}
            >
              <Clock size={14} /> <span>테스트 타이머</span>
            </button>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <button 
            onClick={copyToClipboard} 
            className={`flex items-center gap-2 px-5 py-2.5 rounded-xl border transition-all font-bold text-xs uppercase whitespace-nowrap ${
              isLight 
                ? 'bg-white text-gray-800 border-[#e3e2e0] hover:bg-gray-100 shadow-xs' 
                : 'bg-white/5 border-white/10 text-gray-400 hover:text-white hover:bg-white/10'
            }`}
          >
            <Copy size={16} /> <span className="hidden md:inline">미등원 명단 복사</span>
          </button>
          <button 
            onClick={onClose} 
            className={`p-2.5 rounded-xl border transition-all ${
              isLight 
                ? 'bg-white text-gray-700 border-[#e3e2e0] hover:bg-red-50 hover:text-red-600 hover:border-red-200 shadow-xs' 
                : 'bg-white/5 border-white/10 text-gray-400 hover:text-white'
            }`}
          >
            <X size={20} />
          </button>
        </div>
      </div>

      <AnimatePresence>
        {activeTab === 'timer' && (
          <motion.div 
            initial={{ y: -20, opacity: 0 }} 
            animate={{ y: 0, opacity: 1 }} 
            exit={{ y: -20, opacity: 0 }} 
            className="mb-8 flex flex-col items-center gap-4 shrink-0"
          >
            {/* ⏱️ 단일 타이머 컨트롤러 제어기 */}
            <div className={`flex border rounded-2xl p-3 shadow-xl items-center gap-4 max-w-full overflow-x-auto ${
              isLight ? 'bg-white border-[#e3e2e0] text-[#0f172a]' : 'bg-[#0a0a0a]/90 border-white/10 text-white'
            }`}>
              <div className={`flex items-center gap-2 pr-3 border-r ${isLight ? 'border-[#e3e2e0]' : 'border-white/10'}`}>
                <Clock className="text-blue-600" size={18} />
                <span className={`text-[10px] font-bold uppercase tracking-wider ${isLight ? 'text-[#0f172a]' : 'text-white'}`}>시간 설정</span>
              </div>
              
              {/* 프리셋 시간 선택 */}
              <div className={`flex items-center gap-1 p-1 rounded-xl border ${isLight ? 'bg-gray-100 border-gray-200' : 'bg-white/5 border-white/10'}`}>
                {timerPresets.map((preset) => (
                  <button
                    key={preset}
                    onClick={() => {
                      setSelectedDuration(preset);
                      setCustomDurationInput('');
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                      selectedDuration === preset && customDurationInput === ''
                        ? 'bg-blue-600 text-white shadow-md'
                        : (isLight ? 'text-gray-600 hover:text-black' : 'text-gray-400 hover:text-gray-200')
                    }`}
                  >
                    {preset}분
                  </button>
                ))}
              </div>

              {/* 자유 시간 직접 입력 */}
              <div className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border ${isLight ? 'bg-gray-100 border-gray-200' : 'bg-white/5 border-white/10'}`}>
                <input
                  type="number"
                  min="1"
                  placeholder="자유 입력"
                  value={customDurationInput}
                  onChange={(e) => {
                    setCustomDurationInput(e.target.value);
                  }}
                  className={`w-16 bg-transparent text-xs font-bold focus:outline-none border-b border-transparent focus:border-blue-500 text-center [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
                    isLight ? 'text-[#0f172a]' : 'text-white'
                  }`}
                />
                <span className={`text-[10px] font-bold uppercase ${isLight ? 'text-gray-500' : 'text-gray-500'}`}>분</span>
              </div>

              {/* 스타트 버튼 */}
              <button
                onClick={() => handleStartTimer(selectedIds, () => setSelectedIds([]))}
                disabled={selectedIds.length === 0}
                className={`px-5 py-2 rounded-xl text-xs font-bold uppercase tracking-wider transition-all ${
                  selectedIds.length > 0
                    ? 'bg-indigo-600 text-white hover:bg-indigo-500 shadow-md active:scale-95'
                    : (isLight ? 'bg-gray-200 text-gray-400 cursor-not-allowed' : 'bg-white/5 text-gray-600 cursor-not-allowed')
                }`}
              >
                {selectedIds.length > 0 ? `START (${selectedIds.length}명)` : 'START (학생 선택)'}
              </button>

              {selectedIds.length > 0 && (
                <div className={`pl-3 border-l flex items-center gap-2 ${isLight ? 'border-gray-200' : 'border-white/10'}`}>
                  <button onClick={() => setSelectedIds([])} className={isLight ? "text-gray-500 hover:text-black" : "text-gray-500 hover:text-white"} title="선택 해제">
                    <X size={16} />
                  </button>
                </div>
              )}
            </div>

            {/* 💡 복사되어 동적으로 생성된 타이머 목록 */}
            {activeTimers.length > 0 && (
              <div className={`flex flex-wrap justify-center gap-3 max-w-7xl px-4 py-2 rounded-2xl border ${
                isLight ? 'bg-white border-[#e3e2e0] shadow-xs' : 'bg-white/[0.02] border-white/5'
              }`}>
                {activeTimers.map((timer, idx) => {
                  const elapsed = Math.floor((currentTime.getTime() - timer.startTime) / 1000);
                  const remaining = Math.max(0, timer.duration * 60 - elapsed);
                  const isTimerExpired = remaining <= 0;
                  const theme = getTimerTheme(idx);
                  
                  const minutes = Math.floor(remaining / 60);
                  const seconds = remaining % 60;
                  
                  return (
                    <div 
                      key={timer.id} 
                      className={`flex items-center gap-4 px-4 py-2.5 rounded-xl border transition-all ${
                        isTimerExpired 
                          ? 'bg-red-50 border-red-300 shadow-md animate-pulse' 
                          : (isLight ? 'bg-blue-50/50 border-blue-200 shadow-xs' : `${theme.bg}/10 ${theme.border}/40 shadow-md ${theme.glow}`)
                      }`}
                    >
                      <div className="flex flex-col text-left">
                        <span className={`text-[9px] font-bold uppercase tracking-wider ${isTimerExpired ? 'text-red-600' : (isLight ? 'text-blue-700' : theme.text)}`}>
                          TIMER #{idx + 1} ({timer.duration}m)
                        </span>
                        <div className={`text-base font-bold tabular-nums leading-none mt-1 ${isTimerExpired ? 'text-red-600' : (isLight ? 'text-[#0f172a]' : 'text-white')}`}>
                          {isTimerExpired ? 'EXPIRED' : `${minutes}:${seconds.toString().padStart(2, '0')}`}
                        </div>
                      </div>
                      
                      <div className={`flex items-center gap-1.5 px-2 py-1 rounded-lg border ${
                        isLight ? 'bg-white border-blue-200' : 'bg-white/5 border-white/10'
                      }`}>
                        <span className={`text-[10px] font-bold ${isLight ? 'text-blue-900' : 'text-gray-300'}`}>{timer.studentIds.length}명</span>
                      </div>

                      <div className="flex items-center gap-1">
                        {selectedIds.length > 0 && (
                          <button
                            onClick={() => handleAssignToTimer(timer.id, selectedIds, () => setSelectedIds([]))}
                            className="p-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-500 transition-all shadow-md"
                            title="선택된 학생을 이 타이머에 배정"
                          >
                            <UserPlus size={12} />
                          </button>
                        )}
                        <button
                          onClick={() => handleStopTimer(timer.id)}
                          className={`p-1.5 border rounded-lg transition-all ${
                            isLight ? 'bg-white border-gray-300 text-gray-500 hover:border-red-400 hover:text-red-600 hover:bg-red-50' : 'bg-white/5 border-white/10 hover:border-red-500 hover:bg-red-600/20 text-gray-400 hover:text-red-400'
                          }`}
                          title="타이머 종료 및 삭제"
                        >
                          <RotateCcw size={12} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex-1 overflow-y-auto custom-scrollbar-v pr-2 pb-20 px-4">
        <div className="grid grid-cols-3 md:grid-cols-5 lg:grid-cols-7 xl:grid-cols-9 gap-3">
          {allTodayStudents.map((s, idx) => {
            const currentSession = s.todaySession;
            const status = currentSession?.attendance_status || ATTENDANCE_STATUS.BEFORE;
            const currentHour = currentTime.getHours();
            const studentHour = getStudentHour(s);
            const studentElapsed = getElapsedMinutesForHour(studentHour);
            
            const assignedTimerId = studentTimerMap[s.id];
            const prevStudent = idx > 0 ? allTodayStudents[idx - 1] : null;
            const prevStudentHour = prevStudent ? getStudentHour(prevStudent) : null;
            
            let showHourDivider = studentHour !== prevStudentHour;
            let showTimerDivider = false;
            if (activeTab === 'timer') {
              const prevAssignedTimerId = prevStudent ? studentTimerMap[prevStudent.id] : null;
              showTimerDivider = !!(assignedTimerId && assignedTimerId !== prevAssignedTimerId);
              showHourDivider = !!(!assignedTimerId && (prevAssignedTimerId || studentHour !== prevStudentHour));
            }

            const hasMovedHour = currentSession?.moved_to_hour !== undefined && currentSession?.moved_to_hour !== null && currentSession?.moved_to_hour > 0;
            const isPureAttend = status.startsWith(ATTENDANCE_STATUS.PRESENT);
            const isLate = status.startsWith(ATTENDANCE_STATUS.LATE);
            const isAbsent = status.startsWith(ATTENDANCE_STATUS.ABSENT);
            const isAnyMarked = isPureAttend || isLate || isAbsent;
            const isMakeupActive = (status.startsWith(ATTENDANCE_STATUS.SUPPLEMENT) || hasMovedHour) && !isAnyMarked;
            const isBeforeClass = status === ATTENDANCE_STATUS.BEFORE;
            const isSupplementPending = status === ATTENDANCE_STATUS.SUPPLEMENT && !hasMovedHour;
            const isTimePassed = studentHour !== 999 && studentHour <= currentHour;
            const isLateWarning = isTimePassed && !isAnyMarked && !isSupplementPending && studentElapsed >= (settings.late_threshold || 10);
            const isCriticalWarning = isTimePassed && !isAnyMarked && !isSupplementPending && studentElapsed >= (settings.alert_threshold || 15);
            
            const activeTimerIdx = activeTimers.findIndex(t => t.id === assignedTimerId);
            const sharedTimer = activeTimerIdx !== -1 ? activeTimers[activeTimerIdx] : null;
            let remainingSec = 0, progress = 0, isTimerExpired = false;
            if (sharedTimer) {
              const elapsed = Math.floor((currentTime.getTime() - sharedTimer.startTime) / 1000);
              const total = sharedTimer.duration * 60;
              remainingSec = Math.max(0, total - elapsed);
              progress = Math.min(100, (elapsed / total) * 100);
              isTimerExpired = remainingSec <= 0;
            }
            const displayMinute = (baseM || 0).toString().padStart(2, '0');
            const isActive = activeStudent?.id === s.id && activeStudent?.__courseType === s.__courseType;

            return (
              <React.Fragment key={`${s.id}-${s.__courseType || 'regular'}`}>
                {showTimerDivider && assignedTimerId && (
                  (() => {
                    const timerIdx = activeTimers.findIndex(t => t.id === assignedTimerId);
                    const timerObj = activeTimers[timerIdx];
                    if (!timerObj) return null;
                    const theme = getTimerTheme(timerIdx);
                    return (
                      <div className="col-span-full mt-8 mb-4 flex items-center justify-between gap-4">
                        <div className="flex items-center gap-4">
                          <div className={`px-4 py-1.5 rounded-full border text-[10px] font-bold uppercase tracking-wider shadow-md flex items-center gap-2 ${
                            isLight ? 'bg-blue-50 text-blue-700 border-blue-200' : `${theme.bg} ${theme.border} text-white`
                          }`}>
                            <Clock size={12} /> Timer #{timerIdx + 1} Group
                          </div>
                          <div className={`text-[10px] font-semibold tracking-wide ${isLight ? 'text-gray-600' : 'text-gray-500'}`}>
                            {timerObj.duration}분 설정 세션
                          </div>
                        </div>
                        <div className={`flex-1 h-px ${isLight ? 'bg-gradient-to-r from-blue-200 to-transparent' : `bg-gradient-to-r ${theme.bg}/30 to-transparent`}`} />
                      </div>
                    );
                  })()
                )}
                {showHourDivider && (
                  <div className="col-span-full mt-8 mb-4 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-4">
                      <button 
                        onClick={() => setCollapsedHours(prev => ({ ...prev, [studentHour]: !prev[studentHour] }))}
                        className={`px-3.5 py-1.5 rounded-full border text-[11px] font-bold uppercase tracking-wider shadow-xs transition-all ${
                          isLight 
                            ? (collapsedHours[studentHour] ? 'bg-gray-100 border-gray-300 text-gray-500' : (studentHour === 999 ? 'bg-purple-50 border-purple-200 text-purple-700' : studentHour < currentHour ? 'bg-gray-100 border-gray-200 text-gray-600' : studentHour === currentHour ? 'bg-blue-50 border-blue-200 text-blue-700 font-bold' : 'bg-white border-[#e3e2e0] text-[#0f172a]'))
                            : (collapsedHours[studentHour] ? 'bg-gray-800 border-white/10 text-gray-500' : (studentHour === 999 ? 'bg-indigo-600/20 border-indigo-500/30 text-indigo-400' : studentHour < currentHour ? 'bg-white/5 border-white/10 text-gray-600' : studentHour === currentHour ? 'bg-emerald-500/20 border-emerald-500/30 text-emerald-400' : 'bg-blue-600/20 border-blue-500/30 text-blue-400'))
                        }`}
                      >
                        {studentHour === 999 ? '보강 / 기타 수업' : (studentHour >= 12 ? (studentHour === 12 ? `오후 12:${displayMinute}` : `오후 ${studentHour-12}:${displayMinute}`) : `오전 ${studentHour}:${displayMinute}`) + ' 수업'}
                        <span className="ml-2 opacity-60">{collapsedHours[studentHour] ? '▼' : '▲'}</span>
                      </button>
                      {studentHour !== 999 && !collapsedHours[studentHour] && (
                        <div className="flex items-center gap-2">
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded border uppercase tracking-wider ${
                            isLight 
                              ? (selectedDate !== getTodayStr() ? 'bg-gray-100 text-gray-600 border-gray-200' : (studentElapsed < (settings.late_threshold || 10) ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : studentElapsed < (settings.alert_threshold || 15) ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-red-50 text-red-700 border-red-200'))
                              : (selectedDate !== getTodayStr() ? (selectedDate > getTodayStr() ? 'bg-blue-500/20 text-blue-400 border-blue-500/20' : 'bg-gray-500/20 text-gray-500 border-gray-500/20') : (studentElapsed < (settings.late_threshold || 10) ? 'bg-emerald-500/20 text-emerald-500 border-emerald-500/20' : studentElapsed < (settings.alert_threshold || 15) ? 'bg-amber-500/20 text-amber-500 border-amber-500/20' : 'bg-red-500/20 text-red-500 border-red-500/20'))
                          }`}>
                            {selectedDate === getTodayStr() ? (studentElapsed < 0 ? `${Math.abs(studentElapsed)}분 전` : `${studentElapsed}분 경과`) : (selectedDate > getTodayStr() ? '수업 예정' : '수업 종료')}
                          </span>
                          <div className="flex items-center gap-1 ml-2">
                            <button 
                              onClick={() => handleResetHour(studentHour)} 
                              className={`flex items-center gap-1.5 px-3 py-1 rounded text-[10px] font-bold transition-all border ${
                                isLight 
                                  ? 'bg-white text-gray-700 border-[#e3e2e0] hover:bg-gray-100 shadow-xs' 
                                  : 'bg-white/5 border-white/10 text-gray-400 hover:bg-white/10 hover:text-white'
                              }`}
                            >
                              <RotateCcw size={10} /> 전체 초기화
                            </button>
                            <button 
                              onClick={() => handleFinishHour(studentHour)} 
                              className={`flex items-center gap-1.5 px-3 py-1 rounded text-[10px] font-bold transition-all border ${
                                isLight 
                                  ? 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-600 hover:text-white shadow-xs' 
                                  : 'bg-red-600/10 border-red-500/20 text-red-500 hover:bg-red-600 hover:text-white'
                              }`}
                            >
                              마감하기
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                    <div className={`flex-1 h-px ${isLight ? 'bg-gradient-to-r from-[#e3e2e0] to-transparent' : 'bg-gradient-to-r from-white/10 to-transparent'}`} />
                  </div>
                )}
                <AnimatePresence>
                  {!collapsedHours[studentHour] && (
                    <motion.div 
                      layout 
                      initial={{ opacity: 0, scale: 0.95 }} 
                      animate={{ opacity: 1, scale: 1 }} 
                      exit={{ opacity: 0, scale: 0.95, height: 0, overflow: 'hidden' }}
                      transition={{ duration: 0.2 }}
                      onClick={() => activeTab === 'attendance' ? handleCardClick(s) : handleToggleSelect(s.id)}
                      className={`relative aspect-square rounded-xl border flex flex-col items-center justify-center gap-2 transition-all duration-300 cursor-pointer overflow-hidden ${
                        activeTab === 'timer' 
                          ? (selectedIds.includes(s.id) 
                            ? (isLight ? 'border-blue-600 ring-2 ring-blue-500/30 bg-blue-50' : 'border-blue-500 ring-2 ring-blue-500/30 bg-blue-600/5') 
                            : isTimerExpired 
                            ? 'border-red-500 bg-red-50 shadow-md animate-pulse' 
                            : sharedTimer 
                            ? (() => {
                                const theme = getTimerTheme(activeTimerIdx);
                                return isLight ? 'border-blue-300 bg-blue-50/30 shadow-xs' : `${theme.border} ${theme.bg}/5`;
                              })()
                            : (isLight ? 'border-[#e3e2e0] bg-white text-[#0f172a] shadow-xs' : 'border-white/10 bg-white/5')) 
                          : (isPureAttend 
                            ? (isLight ? 'bg-emerald-50/80 border-emerald-200 shadow-xs' : 'opacity-60 grayscale-[0.2] scale-[0.98] border-white/10 bg-white/5') 
                            : isMakeupActive 
                            ? (isLight ? 'bg-purple-50 border-purple-300 shadow-sm' : 'bg-blue-600/20 border-blue-500 shadow-lg shadow-blue-900/20') 
                            : isAbsent 
                            ? (isLight ? 'bg-rose-50/70 border-rose-300 opacity-70' : 'bg-rose-950/30 border-rose-900/60 opacity-60') 
                            : isLate 
                            ? (isLight ? 'bg-amber-50 border-amber-300 shadow-sm' : 'bg-amber-500/20 border-amber-500 shadow-lg shadow-amber-900/20') 
                            : isCriticalWarning 
                            ? (isLight ? 'bg-orange-50 border-orange-400 shadow-md animate-pulse' : 'bg-orange-500/20 border-orange-500 shadow-[0_0_20px_rgba(249,115,22,0.35)] animate-pulse') 
                            : isLateWarning 
                            ? (isLight ? 'bg-amber-50 border-amber-300 shadow-xs' : 'bg-amber-500/10 border-amber-500') 
                            : isSupplementPending 
                            ? (isLight ? 'bg-indigo-50/50 border-indigo-200 border-dashed' : 'bg-indigo-500/5 border-indigo-500/30 border-dashed') 
                            : (isLight ? 'bg-white border-[#e3e2e0] shadow-xs hover:border-blue-400 hover:bg-blue-50/30' : 'bg-blue-600/5 border-blue-500/50 hover:border-blue-500 hover:bg-blue-500/10'))
                      }`}
                    >
                      {activeTab === 'timer' ? (
                        <>
                          <div className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-20">
                            <svg className="w-24 h-24 rotate-[-90deg]">
                              <circle cx="48" cy="48" r="40" stroke="currentColor" strokeWidth="2" fill="transparent" className={isLight ? "text-gray-300" : "text-white/10"} />
                              {sharedTimer && (
                                <motion.circle 
                                  cx="48" 
                                  cy="48" 
                                  r="40" 
                                  stroke="currentColor" 
                                  strokeWidth="4" 
                                  fill="transparent" 
                                  strokeDasharray="251.2" 
                                  initial={{ strokeDashoffset: 251.2 }} 
                                  animate={{ strokeDashoffset: 251.2 * (progress / 100) }} 
                                  className={`${isTimerExpired ? 'text-red-500' : (isLight ? 'text-blue-600' : getTimerTheme(activeTimerIdx).text)}`} 
                                />
                              )}
                            </svg>
                          </div>
                          {sharedTimer && !isTimerExpired && (
                            <div 
                              className={`absolute bottom-0 left-0 h-1 z-0 transition-all duration-1000 ${isLight ? 'bg-blue-600' : getTimerTheme(activeTimerIdx).bg}`} 
                              style={{ width: `${100 - progress}%` }} 
                            />
                          )}
                          <div className="absolute top-1.5 left-1.5 flex items-center gap-1.5 z-10">
                            <input 
                              type="checkbox" 
                              checked={selectedIds.includes(s.id)} 
                              onChange={() => {}} 
                              className="w-3.5 h-3.5 rounded-sm border-gray-300 bg-white checked:bg-blue-600 cursor-pointer" 
                            />
                          </div>
                          <div className="text-center px-1 relative z-10">
                            <h3 className={`text-2xl font-bold tracking-tight leading-none ${isLight ? 'text-[#0f172a]' : 'text-white drop-shadow-lg'}`}>{s.name}</h3>
                            <div className="flex flex-row items-center gap-1 justify-center mt-2">
                              <p 
                                className={`text-[9.5px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                                  sharedTimer 
                                    ? (isLight ? 'border-blue-300 bg-blue-50 text-blue-800' : `${getTimerTheme(activeTimerIdx).border} ${getTimerTheme(activeTimerIdx).text}`)
                                    : s.grade.includes('초') 
                                    ? (isLight ? 'text-emerald-700 border-emerald-200 bg-emerald-50' : 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10') 
                                    : s.grade.includes('고') 
                                    ? (isLight ? 'text-amber-700 border-amber-200 bg-amber-50' : 'text-amber-400 border-amber-500/30 bg-amber-500/10') 
                                    : (isLight ? 'text-blue-700 border-blue-200 bg-blue-50' : 'text-blue-400 border-blue-500/30 bg-blue-500/10')
                                }`}
                              >
                                {sharedTimer ? `Timer #${activeTimerIdx + 1}` : s.grade}
                              </p>
                              {!sharedTimer && (
                                <p className={`text-[9.5px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                                  s.__courseType === 'elective' 
                                    ? (isLight ? 'text-purple-800 border-purple-200 bg-purple-50' : 'text-fuchsia-400 border-fuchsia-500/30 bg-fuchsia-500/15') 
                                    : (isLight ? 'text-gray-700 border-gray-200 bg-gray-50' : 'text-gray-400 border-white/10 bg-white/5')
                                }`}>
                                  {s.__courseType === 'elective' ? '특강' : '정규'}
                                </p>
                              )}
                            </div>
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="absolute top-1.5 left-1.5 flex items-center gap-1 opacity-80"><div className={`w-1.5 h-1.5 rounded-full ${studentHour === 999 ? 'bg-purple-500' : (studentHour < currentHour ? 'bg-gray-400' : studentHour === currentHour ? 'bg-blue-600' : 'bg-blue-400')}`} /><span className={`text-[8px] font-bold uppercase ${isLight ? 'text-gray-600' : 'text-gray-400'}`}>{studentHour === 999 ? '보강' : (studentHour >= 12 ? (studentHour === 12 ? '12시' : `${studentHour-12}시`) : `${studentHour}시`)}</span></div>
                          <div className="absolute top-1.5 right-1.5 flex items-center gap-1">
                            {/* ⚡ 겉면 직통 시간이동 퀵 버튼 */}
                            <button
                              type="button"
                              title="시간 이동 (교시 변경)"
                              onClick={(e) => {
                                e.stopPropagation();
                                setActiveStudent(s);
                                setIsTimeShiftOpen(true);
                              }}
                              className={`p-1 rounded transition-all flex items-center gap-0.5 border ${
                                isLight 
                                  ? 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-600 hover:text-white shadow-xs' 
                                  : 'bg-blue-500/20 text-blue-400 border-blue-500/30 hover:bg-blue-600 hover:text-white'
                              }`}
                            >
                              <CalendarClock size={11} />
                              <span className="text-[8.5px] font-bold">이동</span>
                            </button>
                            <button onClick={(e) => { e.stopPropagation(); setActiveStudent(s); setIsTimeShiftOpen(false); }} className={`p-1 rounded transition-colors ${isLight ? 'hover:bg-gray-100 text-gray-500 hover:text-black' : 'hover:bg-white/10 text-gray-600 hover:text-white'}`}>
                              <MoreHorizontal size={12} />
                            </button>
                          </div>
                          <div className="text-center px-1"><h3 className={`text-2xl font-bold tracking-tight leading-none ${isPureAttend ? (isLight ? 'text-gray-500 font-semibold' : 'text-gray-500') : isAbsent ? (isLight ? 'text-rose-950/70 font-semibold' : 'text-rose-300/60 font-semibold') : (isLight ? 'text-[#0f172a]' : 'text-white')}`}>{s.name}</h3><div className="mt-2 flex flex-col items-center gap-1">
                            {(() => { 
                              const isES = s.grade.includes('초'); 
                              const isHS = s.grade.includes('고'); 
                              const colorClass = isES 
                                ? (isLight ? 'text-emerald-700 border-emerald-200 bg-emerald-50' : 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10') 
                                : isHS 
                                  ? (isLight ? 'text-amber-700 border-amber-200 bg-amber-50' : 'text-amber-400 border-amber-500/30 bg-amber-500/10') 
                                  : (isLight ? 'text-blue-700 border-blue-200 bg-blue-50' : 'text-blue-400 border-blue-500/30 bg-blue-500/10'); 
                              return (
                                <div className="flex flex-row items-center gap-1 justify-center">
                                  <p className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${isPureAttend && !isLight ? 'text-gray-600 border-white/5 bg-white/5 opacity-50' : colorClass}`}>{s.grade}</p>
                                  {(() => {
                                    const cName = s.courseName || s.todaySession?.course_name;
                                    const courseLabel = s.__courseType === 'elective' 
                                      ? (s.__courseSubject || '특강')
                                      : (s.__courseType === 'makeup' 
                                        ? (cName && cName !== '정규' ? `${cName}` : '정규보강')
                                        : '정규');
                                    const isSpecial = s.__courseType === 'elective' || (s.__courseType === 'makeup' && s.todaySession?.course_name && s.todaySession.course_name !== '정규');
                                    return (
                                      <p className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${isPureAttend && !isLight ? 'text-gray-600 border-white/5 bg-white/5 opacity-50' : (isSpecial ? (isLight ? 'text-purple-800 border-purple-200 bg-purple-50' : 'text-fuchsia-400 border-fuchsia-500/30 bg-fuchsia-500/15') : (isLight ? 'text-gray-700 border-gray-200 bg-gray-50' : 'text-gray-400 border-white/10 bg-white/5'))}`}>{courseLabel}</p>
                                    );
                                  })()}
                                </div>
                              ); 
                            })()}
                            {(() => {
                              const reasonInfo = getLiveCardAttendanceReason(status, s.todaySession);
                              if (!reasonInfo) return null;
                              const reasonStyle =
                                reasonInfo.kind === 'absent'
                                  ? isLight
                                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                                    : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                                  : reasonInfo.kind === 'late'
                                  ? isLight
                                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                                    : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                                  : isLight
                                  ? 'bg-orange-50 text-orange-800 border-orange-200'
                                  : 'bg-orange-500/15 text-orange-300 border-orange-500/30';
                              return (
                                <p
                                  title={`${reasonInfo.label} 사유: ${reasonInfo.reason}`}
                                  className={`max-w-[132px] truncate text-[9.5px] font-bold px-1.5 py-0.5 rounded border ${reasonStyle}`}
                                >
                                  {reasonInfo.reason}
                                </p>
                              );
                            })()}
                          </div></div>
                          {(() => {
                            const isMakeupCard = s.__courseType === 'makeup' || s.todaySession?.is_pure_makeup === true;
                            const badgeText = isMakeupCard 
                              ? '보강' 
                              : (isMakeupActive || (s.isScheduledToday && status.startsWith('보강'))
                                ? '이동' 
                                : (status.startsWith(ATTENDANCE_STATUS.PRESENT) 
                                  ? '출석' 
                                  : status.startsWith(ATTENDANCE_STATUS.LATE) 
                                    ? '지각' 
                                    : status.startsWith(ATTENDANCE_STATUS.ABSENT) 
                                      ? '결석' 
                                      : (status.startsWith('보강') ? '이동' : status)));
                            const badgeStyle = isAbsent 
                              ? (isLight ? 'bg-rose-700 text-white font-bold' : 'bg-rose-900/80 text-rose-300 border border-rose-700/60 font-bold') 
                              : (isLate 
                                ? (isLight ? 'bg-amber-500 text-white font-bold' : 'bg-amber-500 text-black') 
                                : (isMakeupCard 
                                  ? (isLight ? 'bg-blue-50 text-blue-700 border border-blue-200 font-bold' : 'bg-blue-500/20 text-blue-400 border border-blue-500/30') 
                                  : (isMakeupActive 
                                    ? (isLight ? 'bg-purple-50 text-purple-700 border border-purple-200 font-bold' : 'bg-purple-500/20 text-purple-300 border border-purple-500/30') 
                                    : (isLight ? 'bg-gray-100 text-gray-700 border border-gray-200 font-bold' : 'bg-white/10 text-gray-400'))));

                            return (
                              <div className="absolute bottom-1.5 right-1.5 flex items-center gap-1">
                                {/* 💡 하단으로 이동된 상태 인디케이터 아이콘 */}
                                <div className={`w-4 h-4 rounded-full flex items-center justify-center transition-all ${
                                  isPureAttend 
                                    ? (isLight ? 'bg-emerald-600 text-white' : 'bg-white/10 text-gray-500') 
                                    : isMakeupActive 
                                    ? 'bg-purple-600 text-white' 
                                    : isAbsent 
                                    ? (isLight ? 'bg-rose-700 text-white' : 'bg-rose-900 text-rose-200') 
                                    : isLate 
                                    ? 'bg-amber-500 text-white' 
                                    : isCriticalWarning 
                                    ? 'bg-orange-500 text-white' 
                                    : isLateWarning 
                                    ? 'bg-amber-500 text-white' 
                                    : isSupplementPending 
                                    ? 'bg-indigo-50 text-indigo-700 border border-indigo-200' 
                                    : 'bg-blue-600 text-white'
                                }`}>
                                  {isPureAttend ? <Check size={9} strokeWidth={3} /> : isAbsent ? <LogOut size={9} /> : isLate ? <Clock size={9} strokeWidth={3} /> : isMakeupActive ? <CalendarClock size={9} /> : isSupplementPending ? <Plus size={9} strokeWidth={3} /> : <User size={9} />}
                                </div>
                                <div className={`px-1.5 py-0.5 rounded text-[8px] font-bold uppercase tracking-tight ${
                                  isBeforeClass && !isMakeupCard
                                    ? (isLight ? 'bg-blue-50 text-blue-700 border border-blue-200' : 'bg-blue-500/10 text-blue-400 border border-blue-500/20')
                                    : badgeStyle
                                }`}>
                                  {isBeforeClass && !isMakeupCard ? '수업전' : badgeText}
                                </div>
                              </div>
                            );
                          })()}
                          {!isAnyMarked && !isSupplementPending && isLateWarning && <div className={`absolute bottom-1 left-1 flex items-center gap-1 px-1.5 py-0.5 rounded text-[8px] font-bold uppercase tracking-tight ${isCriticalWarning ? (isLight ? 'bg-orange-600 text-white' : 'bg-orange-500 text-white') : (isLight ? 'bg-amber-500 text-white' : 'bg-amber-500 text-black')}`}><AlertCircle size={8} /> {isCriticalWarning ? '미등원' : '지각위험'}</div>}
                        </>
                      )}
                      <AnimatePresence>
                        {isActive && (
                          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className={`absolute inset-0 z-20 flex flex-col items-center justify-center p-1 backdrop-blur-md ${
                            isLight ? 'bg-white/98 text-[#0f172a] border border-[#e3e2e0] shadow-2xl' : 'bg-black/95 text-white'
                          }`} onClick={(e) => e.stopPropagation()}>
                            {!isTimeShiftOpen ? (
                              <div className="flex flex-col gap-1 w-full h-full p-0.5">
                                <div className="grid grid-cols-2 gap-1 flex-1 min-h-0">
                                  <button onClick={() => handleQuickAction(s, ATTENDANCE_STATUS.BEFORE)} className={`flex flex-col items-center justify-center rounded transition-all group p-1 border ${
                                    isLight ? 'bg-gray-50 border-gray-200 hover:bg-gray-100 text-gray-700' : 'bg-white/5 border-white/10 hover:bg-white/10 text-gray-400'
                                  }`}><RotateCcw size={16} className={isLight ? "text-gray-600" : "text-gray-400"} /><span className="text-[10px] font-bold uppercase mt-1">초기화</span></button>
                                  <button onClick={() => handleQuickAction(s, ATTENDANCE_STATUS.LATE)} className={`flex flex-col items-center justify-center rounded transition-all group p-1 border ${
                                    isLight ? 'bg-amber-50 border-amber-200 text-amber-900 hover:bg-amber-500 hover:text-white' : 'bg-amber-600/20 border-amber-500/20 text-amber-500 hover:bg-amber-600'
                                  }`}><Clock size={16} className={isLight ? "text-amber-700" : "text-amber-500"} /><span className="text-[10px] font-bold uppercase mt-1">지각</span></button>
                                  <button onClick={() => handleQuickAction(s, ATTENDANCE_STATUS.ABSENT)} className="flex flex-col items-center justify-center bg-red-600/20 border border-red-500/20 rounded hover:bg-red-600 transition-all group p-1"><X size={16} className="text-red-500 group-hover:text-white" /><span className="text-[10px] font-black uppercase mt-1">결석</span></button>
                                  <button onClick={() => setIsTimeShiftOpen(true)} className="flex flex-col items-center justify-center bg-blue-600/20 border border-blue-500/20 rounded hover:bg-blue-600 transition-all group p-1"><CalendarClock size={16} className="text-blue-500 group-hover:text-white" /><span className="text-[10px] font-black uppercase mt-1">시간 이동</span></button>
                                </div>
                              </div>
                            ) : (
                              <div className="flex flex-col w-full h-full p-1 text-[8px]">
                                <div className="flex items-center justify-between mb-1">
                                  <button 
                                    onClick={() => setIsTimeShiftOpen(false)} 
                                    className={`flex items-center gap-0.5 text-[7.5px] font-bold uppercase ${
                                      isLight ? 'text-gray-600 hover:text-black' : 'text-gray-400 hover:text-white'
                                    }`}
                                  >
                                    <ArrowLeft size={8} /> 뒤로
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => { e.stopPropagation(); handleTimeShift(s, null); }}
                                    className={`px-1 py-0.5 rounded text-[7px] font-bold border transition-all ${
                                      isLight ? 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100' : 'bg-amber-500/20 text-amber-300 border-amber-500/40 hover:bg-amber-500/30'
                                    }`}
                                  >
                                    원래 복귀
                                  </button>
                                </div>

                                {/* 분 단위 직접 입력 */}
                                <div className="flex gap-1 mb-1" onClick={(e) => e.stopPropagation()}>
                                  <input
                                    type="time"
                                    step="600"
                                    defaultValue={scheduleValueToTimeInput(s.todaySession?.moved_to_hour) || '17:00'}
                                    id={`live_time_${s.id}`}
                                    className={`flex-1 px-1 py-0.5 rounded border text-[8px] font-bold text-center outline-none ${
                                      isLight ? 'bg-white border-gray-300 text-gray-900' : 'bg-black/60 border-white/20 text-white'
                                    }`}
                                  />
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      const inputEl = document.getElementById(`live_time_${s.id}`) as HTMLInputElement;
                                      const val = timeInputToScheduleValue(inputEl?.value);
                                      if (val !== null) {
                                        handleTimeShift(s, val);
                                      } else {
                                        alert('유효한 시각을 입력해 주세요.');
                                      }
                                    }}
                                    className="px-1.5 py-0.5 bg-blue-600 hover:bg-blue-500 text-white font-bold text-[7.5px] rounded shadow-xs"
                                  >
                                    이동
                                  </button>
                                </div>

                                <div className="grid grid-cols-4 gap-0.5 flex-1">
                                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(num => {
                                    const targetHour = isPm ? (num === 12 ? 12 : num + 12) : (num === 12 ? 0 : num);
                                    const targetHHMM = targetHour * 100;
                                    return (
                                      <button 
                                        key={num} 
                                        onClick={(e) => { e.stopPropagation(); handleTimeShift(s, targetHHMM); }} 
                                        className={`py-0.5 rounded text-[7.5px] font-bold transition-all border ${
                                          isLight 
                                            ? 'bg-blue-50 text-blue-950 border-blue-200 hover:bg-blue-600 hover:text-white' 
                                            : 'bg-white/10 text-white border-white/20 hover:bg-blue-600'
                                        }`}
                                      >
                                        {num}시
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </motion.div>
                  )}
                </AnimatePresence>
              </React.Fragment>
            );
          })}
        </div>
      </div>

      <div className="absolute bottom-6 left-1/2 -translate-x-1/2 px-8 py-3 bg-[#0a0a0a]/95 backdrop-blur-md border border-white/10 rounded-full flex items-center justify-center gap-6 z-30 shadow-2xl shrink-0">
        <div className="flex items-center gap-2"><span className="text-[9px] font-black text-gray-500 uppercase tracking-tighter">전체</span><span className="text-xl font-black text-white">{stats.total}</span></div>
        <div className="w-px h-6 bg-white/10" />
        <div className="flex items-center gap-2"><span className="text-[9px] font-black text-emerald-500 uppercase tracking-tighter">출석</span><span className="text-xl font-black text-emerald-500">{stats.attended}</span></div>
        <div className="flex items-center gap-2"><span className="text-[9px] font-black text-amber-500 uppercase tracking-tighter">지각</span><span className="text-xl font-black text-amber-500">{stats.late}</span></div>
        <div className="flex items-center gap-2"><span className="text-[9px] font-black text-red-500 uppercase tracking-tighter">결석</span><span className="text-xl font-black text-red-500">{stats.absent}</span></div>
        <div className="flex items-center gap-2"><span className="text-[9px] font-black text-amber-500 uppercase tracking-tighter opacity-70">확인 필요</span><span className="text-xl font-black text-amber-500 animate-pulse">{stats.pending}</span></div>
        <div className="flex items-center gap-2"><span className="text-[9px] font-black text-blue-500 uppercase tracking-tighter">예정</span><span className="text-xl font-black text-blue-500 opacity-60">{stats.upcoming}</span></div>
      </div>
    </motion.div>
  );
}
