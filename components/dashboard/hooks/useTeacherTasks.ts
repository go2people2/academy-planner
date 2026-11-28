import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { getTodayStr } from '@/lib/utils';
import { Student, Teacher, AbsenceLinkContext } from '@/types/dashboard';
import { findMakeupSlotConflicts, parseMakeupNotes } from '../utils/makeupGroupUtils';

export interface TeacherTaskItem {
  id: string;
  academy_id: string;
  title: string;
  content: string;
  start_date: string;
  target_date: string;
  display_period_type: 'custom' | 'weekly' | 'monthly';
  is_completed: boolean;
  created_by: string;
  created_at: string;
  type?: string;
}

export const buildMakeupPayload = (params: {
  studentId: string;
  studentName?: string;
  academyId: string;
  makeupDate: string;
  makeupTime: string;
  makeupEndTime: string;
  makeupType: string;
  makeupReason?: string;
  courseName?: string;
  absenceSessionId?: string | null;
  absenceDate?: string | null;
  makeupGroupId?: string | null;
}) => {
  const {
    studentId, studentName, academyId, makeupDate, makeupTime,
    makeupEndTime, makeupType, makeupReason, courseName = '정규',
    absenceSessionId = null, absenceDate = null, makeupGroupId = null
  } = params;
  const hour = makeupTime ? parseInt(makeupTime.split(':')[0], 10) : 19;
  const noteText = makeupReason && makeupReason.trim() ? `[${makeupType}] (${makeupReason.trim()})` : `[${makeupType}]`;
  const timeRange = `${makeupTime}~${makeupEndTime}`;

  return {
    student_id: studentId,
    student_name: studentName || '학생',
    academy_id: academyId,
    session_date: makeupDate,
    attendance_status: `보강:${timeRange}`,
    attendance_reason: '보강 수업',
    moved_to_hour: hour,
    status: 'none',
    is_pure_makeup: true,
    special_notes: noteText,
    course_name: courseName,
    absence_session_id: absenceSessionId,
    absence_date: absenceDate,
    makeup_group_id: makeupGroupId,
    makeup_time_range: timeRange
  };
};

export interface UseTeacherTasksProps {
  academyInfo: any;
  students: Student[];
  teachers: Teacher[];
  currentUser: any;
  onRefreshStudents?: (showLoader?: boolean) => Promise<void>;
  absenceLinkPreset?: AbsenceLinkContext | null;
  onClearAbsenceLinkPreset?: () => void;
  onlyMakeupsMode?: boolean;
}

export function useTeacherTasks({
  academyInfo,
  students,
  teachers,
  currentUser,
  onRefreshStudents,
  absenceLinkPreset,
  onClearAbsenceLinkPreset,
  onlyMakeupsMode = false,
}: UseTeacherTasksProps) {
  const [activeTab, setActiveTab] = useState<'tasks' | 'makeups' | 'suggestions' | 'surveys' | 'links'>(
    onlyMakeupsMode ? 'makeups' : 'tasks'
  );

  useEffect(() => {
    if (onlyMakeupsMode) {
      setActiveTab('makeups');
    } else if (activeTab === 'makeups' && !absenceLinkPreset) {
      setActiveTab('tasks');
    }
  }, [onlyMakeupsMode]);
  const [tasks, setTasks] = useState<TeacherTaskItem[]>([]);
  const [makeups, setMakeups] = useState<any[]>([]);
  const [isTaskLoading, setIsTaskLoading] = useState(false);
  const [isMakeupLoading, setIsMakeupLoading] = useState(false);
  const [showOnlyMyTasks, setShowOnlyMyTasks] = useState<boolean>(false);
  const [hiddenTaskIds, setHiddenTaskIds] = useState<string[]>([]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem('ams_hidden_task_ids');
      if (stored) {
        try {
          setHiddenTaskIds(JSON.parse(stored));
        } catch (e) {
          console.error(e);
        }
      }
    }
  }, []);

  // --- Task Form States ---
  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskContent, setTaskContent] = useState('');
  const [taskTargetDate, setTaskTargetDate] = useState(getTodayStr());
  const [taskAssignee, setTaskAssignee] = useState(currentUser?.id || '');
  const [isPermanentTask, setIsPermanentTask] = useState(false);

  // --- Makeup Form States ---
  const [isMakeupModalOpen, setIsMakeupModalOpen] = useState(false);
  const [editMakeupGroup, setEditMakeupGroup] = useState<any | null>(null);
  const [makeupDate, setMakeupDate] = useState(getTodayStr());
  const [makeupTime, setMakeupTime] = useState<string>('19:00');
  const [makeupEndTime, setMakeupEndTime] = useState<string>('22:00');
  const [makeupType, setMakeupType] = useState<string>('결석 보강');
  const [makeupReason, setMakeupReason] = useState<string>('');
  const [makeupSearch, setMakeupSearch] = useState('');
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [makeupGradeFilter, setMakeupGradeFilter] = useState<string>('all');
  const [makeupDayFilter, setMakeupDayFilter] = useState<string>('all');
  const [showOnlyMyStudentsInMakeup, setShowOnlyMyStudentsInMakeup] = useState<boolean>(true);
  const [courseFilterMode, setCourseFilterMode] = useState<'all' | 'regularOnly' | 'electiveOnly'>('all');

  // 💡 [연동 보강 모드] 이미 처리/오픈된 프리셋을 추적하여 최초 1회만 모달을 열고, 저장 후 재오픈 방지
  const handledPresetRef = useRef<string | null>(null);

  useEffect(() => {
    if (absenceLinkPreset && absenceLinkPreset.source === 'absence-popup') {
      const presetKey = `${absenceLinkPreset.absenceSessionId || absenceLinkPreset.studentId}_${absenceLinkPreset.absenceDate}_${absenceLinkPreset.courseName}`;

      if (handledPresetRef.current !== presetKey) {
        handledPresetRef.current = presetKey;
        setActiveTab('makeups');
        setIsMakeupModalOpen(true);
        setEditMakeupGroup(null);

        const isSpecial = absenceLinkPreset.courseName && absenceLinkPreset.courseName !== '정규';
        const itemKey = isSpecial ? `${absenceLinkPreset.studentId}_special_${absenceLinkPreset.courseName}` : absenceLinkPreset.studentId;

        setSelectedStudentIds([itemKey]);
        setMakeupType('결석 보강');
        setMakeupReason(`${absenceLinkPreset.absenceDate} 결석분`);
        const today = getTodayStr();
        setMakeupDate(absenceLinkPreset.absenceDate > today ? absenceLinkPreset.absenceDate : today);
      }
    } else if (!absenceLinkPreset) {
      handledPresetRef.current = null;
      // 💡 일반 탭으로 진입했거나 결석 연동이 해제된 경우 모달 자동 오픈 및 고정값 해제
      setIsMakeupModalOpen(false);
      setSelectedStudentIds([]);
      setMakeupType('결석 보강');
      setMakeupReason('');
      setMakeupSearch('');
      setMakeupDate(getTodayStr());
    }
  }, [absenceLinkPreset]);

  const [makeupCardSearch, setMakeupCardSearch] = useState<string>('');
  const [makeupCardPeriod, setMakeupCardPeriod] = useState<'today' | 'month' | 'all' | 'custom'>('today');
  const [makeupCardStartDate, setMakeupCardStartDate] = useState<string>(getTodayStr());
  const [makeupCardEndDate, setMakeupCardEndDate] = useState<string>(getTodayStr());

  const [editingMemoId, setEditingMemoId] = useState<string | null>(null);
  const [editingMemoText, setEditingMemoText] = useState<string>('');

  const getMonthlyMakeupCount = useCallback((studentId: string, sessionDate: string, makeupId?: string) => {
    if (!studentId || !sessionDate) return 1;
    const monthKey = sessionDate.slice(0, 7);
    const studentMonthMakeups = makeups
      .filter(m => m.student_id === studentId && m.session_date && m.session_date.startsWith(monthKey))
      .sort((a, b) => a.session_date.localeCompare(b.session_date) || (a.created_at || '').localeCompare(b.created_at || ''));

    const index = studentMonthMakeups.findIndex(m => m.id === makeupId || m.session_date === sessionDate);
    return index >= 0 ? index + 1 : 1;
  }, [makeups]);

  const handleSaveMemo = async (makeupId: string) => {
    try {
      setMakeups(prev => prev.map(m => m.id === makeupId ? { ...m, attendance_reason: editingMemoText } : m));
      setEditingMemoId(null);

      const { error } = await supabase
        .from('ams_session_logs')
        .update({ attendance_reason: editingMemoText })
        .eq('id', makeupId);

      if (error) throw error;
      if (onRefreshStudents) onRefreshStudents(false);
    } catch (err) {
      console.error('Error saving memo:', err);
      alert('메모 저장 중 오류가 발생했습니다.');
      fetchMakeups();
    }
  };

  const fetchTasks = useCallback(async () => {
    if (!academyInfo?.id) return;
    setIsTaskLoading(true);
    try {
      const { data, error } = await supabase
        .from('ams_tasks')
        .select('*')
        .eq('academy_id', academyInfo.id)
        .or('type.is.null,type.in.(manual,link)')
        .order('target_date', { ascending: true });

      if (error) throw error;
      setTasks(data || []);
    } catch (err) {
      console.error('Error fetching tasks:', err);
    } finally {
      setIsTaskLoading(false);
    }
  }, [academyInfo?.id]);

  const fetchMakeups = useCallback(async () => {
    if (!academyInfo?.id) return;
    setIsMakeupLoading(true);
    try {
      const { data, error } = await supabase
        .from('ams_session_logs')
        .select('*')
        .eq('academy_id', academyInfo.id)
        .or('attendance_status.ilike.보강%,special_notes.ilike.%보강%,attendance_reason.ilike.%보강%')
        .order('session_date', { ascending: false });

      if (error) throw error;
      setMakeups(data || []);
    } catch (err) {
      console.error('Error fetching makeups:', err);
    } finally {
      setIsMakeupLoading(false);
    }
  }, [academyInfo?.id]);

  useEffect(() => {
    fetchTasks();
    fetchMakeups();
  }, [fetchTasks, fetchMakeups]);

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim() || !academyInfo?.id) return;

    try {
      const newTask = {
        academy_id: academyInfo.id,
        title: taskTitle.trim(),
        content: taskContent.trim(),
        start_date: getTodayStr(),
        target_date: taskTargetDate,
        display_period_type: 'custom',
        is_completed: false,
        created_by: taskAssignee || currentUser?.id || '',
        type: 'manual'
      };

      const { error } = await supabase
        .from('ams_tasks')
        .insert([newTask]);

      if (error) throw error;

      setTaskTitle('');
      setTaskContent('');
      setTaskTargetDate(getTodayStr());
      setTaskAssignee(currentUser?.id || '');
      setIsPermanentTask(false);
      setIsTaskModalOpen(false);
      fetchTasks();
    } catch (err) {
      console.error('Error adding task:', err);
      alert('업무 등록에 실패했습니다.');
    }
  };

  const handleToggleTask = async (taskId: string, currentStatus: boolean) => {
    try {
      setTasks(prev => prev.map(t => t.id === taskId ? { ...t, is_completed: !currentStatus } : t));

      const { error } = await supabase
        .from('ams_tasks')
        .update({ is_completed: !currentStatus })
        .eq('id', taskId);

      if (error) throw error;
    } catch (err) {
      console.error('Error toggling task:', err);
      fetchTasks();
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    if (!confirm('해당 업무를 삭제하시겠습니까?')) return;
    try {
      setTasks(prev => prev.filter(t => t.id !== taskId));
      const { error } = await supabase
        .from('ams_tasks')
        .delete()
        .eq('id', taskId);

      if (error) throw error;
    } catch (err) {
      console.error('Error deleting task:', err);
      fetchTasks();
    }
  };

  const handleHideTask = (taskId: string) => {
    setHiddenTaskIds(prev => {
      const next = [...prev, taskId];
      localStorage.setItem('ams_hidden_task_ids', JSON.stringify(next));
      return next;
    });
  };

  const handleAddMakeups = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!academyInfo?.id) return;

    if (editMakeupGroup) {
      try {
        const hour = makeupTime ? parseInt(makeupTime.split(':')[0], 10) : 19;
        const timeRange = `${makeupTime}~${makeupEndTime}`;
        const existingGroupId =
          editMakeupGroup.makeupGroupId ||
          editMakeupGroup.items.find((i: any) => i.makeup_group_id)?.makeup_group_id ||
          crypto.randomUUID();

        const excludeIds = editMakeupGroup.items.map((item: any) => item.id);
        const existingCandidates = editMakeupGroup.items.map((item: any) => ({
          studentId: item.student_id,
          studentName: item.student_name,
          courseName: item.course_name || '정규'
        }));
        const addedCandidates = selectedStudentIds.map(studentId => {
          const student = students.find(s => s.id === studentId);
          return {
            studentId,
            studentName: student?.name,
            courseName: '정규'
          };
        });

        const conflicts = findMakeupSlotConflicts(
          makeups,
          [...existingCandidates, ...addedCandidates],
          makeupDate,
          hour,
          excludeIds
        );

        if (conflicts.length > 0) {
          const names = Array.from(new Set(conflicts.map(c => c.student_name || '학생'))).join(', ');
          alert(`충돌 오류: [${names}] 학생에게 같은 날짜(${makeupDate}) ${hour}시대에 이미 다른 보강이 등록되어 있습니다. 덮어쓰지 않고 중단했습니다.`);
          return;
        }

        const newNotes = makeupReason && makeupReason.trim() ? `[${makeupType}] (${makeupReason.trim()})` : `[${makeupType}]`;

        const updateResults = await Promise.all(
          editMakeupGroup.items.map((item: any) => {
            const isAlreadyChecked =
              item.attendance_status === '출석' ||
              item.attendance_status === '결석' ||
              item.attendance_status === '지각';

            return supabase
              .from('ams_session_logs')
              .update({
                session_date: makeupDate,
                ...(isAlreadyChecked ? {} : { attendance_status: `보강:${timeRange}` }),
                attendance_reason: '보강 수업',
                moved_to_hour: hour,
                is_pure_makeup: true,
                special_notes: newNotes,
                makeup_group_id: existingGroupId,
                makeup_time_range: timeRange
              })
              .eq('id', item.id);
          })
        );

        const updateError = updateResults.find(r => r.error)?.error;
        if (updateError) throw updateError;

        if (selectedStudentIds.length > 0) {
          const payloads = selectedStudentIds.map(studentId => {
            const student = students.find(s => s.id === studentId);
            return buildMakeupPayload({
              studentId,
              studentName: student?.name,
              academyId: academyInfo.id,
              makeupDate,
              makeupTime,
              makeupEndTime,
              makeupType,
              makeupReason,
              courseName: '정규',
              makeupGroupId: existingGroupId
            });
          });

          const { error: insertErr } = await supabase
            .from('ams_session_logs')
            .insert(payloads);
          if (insertErr) throw insertErr;
        }

        setIsMakeupModalOpen(false);
        setEditMakeupGroup(null);
        setSelectedStudentIds([]);
        setMakeupSearch('');
        setMakeupType('결석 보강');
        setMakeupEndTime('21:00');

        await fetchMakeups();
        if (onRefreshStudents) await onRefreshStudents(false);
        alert('보강 정보가 일괄 수정되었습니다.');
      } catch (err: any) {
        console.error('Error updating group makeup sessions:', err);
        if (err?.code === '23505') {
          alert('저장 충돌 오류: 동일 학생·날짜·시간대에 이미 다른 수업 또는 보강이 존재합니다.');
        } else {
          alert('보강 수정에 실패했습니다.');
        }
      }
    } else {
      if (selectedStudentIds.length === 0) return;
      try {
        // 💡 [결석 연동 보강 엄격 검증]
        if (absenceLinkPreset && absenceLinkPreset.source === 'absence-popup') {
          // 1. 날짜 검증: 보강 예정일이 원인 결석일보다 과거인 경우 저장 차단
          if (makeupDate < absenceLinkPreset.absenceDate) {
            alert(`보강 예정일(${makeupDate})은 원인 결석일(${absenceLinkPreset.absenceDate})보다 이전일 수 없습니다.`);
            return;
          }

          // 2. 원본 결석 세션 정보 검증
          const isValidSessionLogId = (value: unknown): boolean => {
            const normalized = String(value ?? '').trim();
            return /^[1-9]\d*$/.test(normalized);
          };

          if (!isValidSessionLogId(absenceLinkPreset.absenceSessionId)) {
            alert('결석 세션의 식별자를 확인할 수 없습니다. 수업표를 새로고침한 뒤 다시 시도해 주세요.');
            return;
          }

          const targetStudent = students.find(s => s.id === absenceLinkPreset.studentId || s.originalId === absenceLinkPreset.studentId);
          const sourceAbsence = targetStudent?.allLogs?.find((l: any) => String(l.id) === String(absenceLinkPreset.absenceSessionId));

          const hasValidIds = Boolean(
            sourceAbsence?.id &&
            sourceAbsence?.student_id &&
            sourceAbsence?.academy_id &&
            absenceLinkPreset?.absenceSessionId &&
            absenceLinkPreset?.studentId &&
            academyInfo?.id
          );

          const isValidAbsenceLink =
            hasValidIds &&
            sourceAbsence &&
            String(sourceAbsence.id).trim() === String(absenceLinkPreset.absenceSessionId).trim() &&
            String(sourceAbsence.student_id).trim() === String(absenceLinkPreset.studentId).trim() &&
            String(sourceAbsence.academy_id).trim() === String(academyInfo.id).trim() &&
            sourceAbsence.is_pure_makeup !== true &&
            sourceAbsence.attendance_status?.startsWith('결석') &&
            (sourceAbsence.session_date || sourceAbsence.date) === absenceLinkPreset.absenceDate &&
            (sourceAbsence.course_name || '정규') === absenceLinkPreset.courseName;

          if (!isValidAbsenceLink) {
            alert('결석 연결 정보를 확인할 수 없습니다. 수업표에서 다시 시작해 주세요.');
            return;
          }
        }

        const newMakeupGroupId = crypto.randomUUID();
        const payloads = selectedStudentIds.map(itemKey => {
          let realStudentId = itemKey;
          let courseName = '정규';

          if (itemKey.includes('_special_')) {
            const parts = itemKey.split('_special_');
            realStudentId = parts[0];
            let rawCourse = parts.slice(1).join('_special_');
            rawCourse = rawCourse.replace(/_\d+$/, '').trim();

            const student = students.find(s => s.id === realStudentId || s.originalId === realStudentId);
            let matchedSubject = (student as any)?.courseName || (student as any)?.electiveCourse?.subject;

            if (!matchedSubject && student?.book_courses?.['__elective_courses']) {
              try {
                const parsed = typeof student.book_courses['__elective_courses'] === 'string'
                  ? JSON.parse(student.book_courses['__elective_courses'])
                  : student.book_courses['__elective_courses'];
                if (Array.isArray(parsed) && parsed.length > 0) {
                  const match = parsed.find((c: any) => c?.subject && (rawCourse.includes(c.subject) || c.subject.includes(rawCourse)));
                  if (match) matchedSubject = match.subject;
                  else if (parsed[0]?.subject) matchedSubject = parsed[0].subject;
                }
              } catch (e) {}
            }

            courseName = matchedSubject || (rawCourse && rawCourse !== 'undefined' ? rawCourse : '특강');
          }

          const student = students.find(s => s.id === realStudentId || s.originalId === realStudentId);

          const isLinked = absenceLinkPreset && absenceLinkPreset.source === 'absence-popup' && realStudentId === absenceLinkPreset.studentId;

          return buildMakeupPayload({
            studentId: realStudentId,
            studentName: student?.name,
            academyId: academyInfo.id,
            makeupDate,
            makeupTime,
            makeupEndTime,
            makeupType,
            makeupReason,
            courseName: isLinked ? absenceLinkPreset.courseName : courseName,
            absenceSessionId: isLinked ? absenceLinkPreset.absenceSessionId : null,
            absenceDate: isLinked ? absenceLinkPreset.absenceDate : null,
            makeupGroupId: newMakeupGroupId
          });
        });

        const hour = makeupTime ? parseInt(makeupTime.split(':')[0], 10) : 19;
        const conflicts = findMakeupSlotConflicts(
          makeups,
          payloads.map(p => ({
            studentId: p.student_id,
            studentName: p.student_name,
            courseName: p.course_name
          })),
          makeupDate,
          hour
        );

        if (conflicts.length > 0) {
          const names = Array.from(new Set(conflicts.map(c => c.student_name || '학생'))).join(', ');
          alert(`충돌 오류: [${names}] 학생에게 같은 날짜(${makeupDate}) ${hour}시대에 이미 다른 보강이 등록되어 있습니다. 덮어쓰지 않고 중단했습니다.`);
          return;
        }

        const { error } = await supabase
          .from('ams_session_logs')
          .insert(payloads);

        if (error) throw error;

        await fetchMakeups();

        setIsMakeupModalOpen(false);
        setEditMakeupGroup(null);

        setSelectedStudentIds([]);
        setMakeupType('결석 보강');
        setMakeupReason('');
        setMakeupSearch('');
        setMakeupDate(getTodayStr());
        setMakeupEndTime('21:00');
        setMakeupGradeFilter('all');
        setMakeupDayFilter('all');
        setShowOnlyMyStudentsInMakeup(true);

        // 💡 [결석 연동 컨텍스트 해제] 완전한 일반 보강 목록 모드로 복귀
        if (onClearAbsenceLinkPreset) {
          onClearAbsenceLinkPreset();
        }

        if (onRefreshStudents) {
          await onRefreshStudents(false);
        }
      } catch (err: any) {
        console.error('Error adding makeup sessions:', err);
        if (err?.code === '23505') {
          alert('저장 충돌 오류: 동일 학생·날짜·시간대에 이미 다른 수업 또는 보강이 존재합니다.');
        } else {
          alert('보강 추가에 실패했습니다.');
        }
      }
    }
  };

  const handleOpenEditMakeupModal = (group: any) => {
    setEditMakeupGroup(group);
    setMakeupDate(group.session_date);
    setMakeupTime(group.time);
    setMakeupEndTime(group.endTime);
    setMakeupType(group.type);

    let pureReason = '';
    if (group.notes && group.notes.includes('(') && group.notes.includes(')')) {
      pureReason = group.notes.substring(group.notes.indexOf('(') + 1, group.notes.lastIndexOf(')')).trim();
    }
    setMakeupReason(pureReason);
    setSelectedStudentIds([]);
    setIsMakeupModalOpen(true);
  };

  const handleDeleteMakeupGroup = async (group: any) => {
    if (!confirm(`[${group.session_date} ${group.time}] 보강 일정에 포함된 원생 ${group.items.length}명의 보강 예약을 정말 삭제하시겠습니까?`)) return;

    try {
      const idsToDelete = group.items.map((item: any) => item.id);
      const { error } = await supabase
        .from('ams_session_logs')
        .delete()
        .in('id', idsToDelete);

      if (error) throw error;

      await fetchMakeups();
      if (onRefreshStudents) await onRefreshStudents(false);
      alert('해당 보강 일정이 정상적으로 삭제되었습니다.');
    } catch (err) {
      console.error('Error deleting makeup group:', err);
      alert('보강 삭제 중 오류가 발생했습니다.');
    }
  };

  const handleOpenEditGroupMakeup = useCallback((group: any) => {
    setEditMakeupGroup(group);
    setMakeupDate(group.date);

    const firstItem = group.items[0];
    const timeRange = (firstItem?.makeup_time_range || group.time || '').trim();
    let startTime = '19:00';
    let endTime = '21:00';
    if (timeRange.includes('~')) {
      const parts = timeRange.split('~');
      startTime = parts[0].trim();
      endTime = parts[1].trim();
    } else if (/^\d{1,2}:\d{2}$/.test(timeRange)) {
      startTime = timeRange;
      endTime = '';
    }
    setMakeupTime(startTime);
    setMakeupEndTime(endTime || `${String(parseInt(startTime.split(':')[0], 10) + 2).padStart(2, '0')}:00`);

    const notes = firstItem?.special_notes || firstItem?.completed_classwork_text || '';
    const { type, reason } = parseMakeupNotes(notes);

    setMakeupType(type);
    setMakeupReason(reason);
    setIsMakeupModalOpen(true);
  }, []);

  const handleMakeupAttendance = useCallback(async (logId: string, studentId: string, date: string, status: string) => {
    try {
      setMakeups(prev => prev.map(m => m.id === logId ? { ...m, attendance_status: status } : m));

      const { error } = await supabase
        .from('ams_session_logs')
        .update({
          attendance_status: status,
          attendance_reason: '보강 수업'
        })
        .eq('id', logId);

      if (error) throw error;

      if (onRefreshStudents) await onRefreshStudents(false);
      fetchMakeups();
    } catch (err) {
      console.error('Error updating makeup attendance:', err);
      fetchMakeups();
    }
  }, [fetchMakeups, onRefreshStudents]);

  const handleDeleteMakeup = useCallback(async (logId: string) => {
    if (!confirm('이 보강 스케줄 예약을 취소하시겠습니까?')) return;
    try {
      setMakeups(prev => prev.filter(m => m.id !== logId));

      await supabase
        .from('ams_session_logs')
        .update({
          attendance_status: 'BEFORE',
          attendance_reason: null
        })
        .eq('id', logId);

      const { error } = await supabase
        .from('ams_session_logs')
        .delete()
        .eq('id', logId);

      if (error) throw error;

      if (onRefreshStudents) await onRefreshStudents(true);
      fetchMakeups();
    } catch (err) {
      console.error('Error deleting makeup:', err);
      fetchMakeups();
    }
  }, [fetchMakeups, onRefreshStudents]);

  const handleDeleteGroupMakeups = useCallback(async (makeupsInGroup: any[]) => {
    if (makeupsInGroup.length === 0) return;
    const count = makeupsInGroup.length;
    if (!confirm(`이 시간대의 보강 예약(${count}명)을 모두 취소하시겠습니까?`)) return;

    try {
      const idsToDelete = makeupsInGroup.map(m => m.id);
      setMakeups(prev => prev.filter(m => !idsToDelete.includes(m.id)));

      await supabase
        .from('ams_session_logs')
        .update({
          attendance_status: 'BEFORE',
          attendance_reason: null
        })
        .in('id', idsToDelete);

      const { error } = await supabase
        .from('ams_session_logs')
        .delete()
        .in('id', idsToDelete);

      if (error) throw error;

      if (onRefreshStudents) await onRefreshStudents(true);
      fetchMakeups();
    } catch (err) {
      console.error('Error deleting group makeups:', err);
      fetchMakeups();
    }
  }, [fetchMakeups, onRefreshStudents]);

  const handleDeleteSingleMakeup = async (makeupId: string, studentName: string) => {
    if (!confirm(`[${studentName}] 학생의 보강 예약을 삭제하시겠습니까?`)) return;

    try {
      const { error } = await supabase
        .from('ams_session_logs')
        .delete()
        .eq('id', makeupId);

      if (error) throw error;

      await fetchMakeups();
      if (onRefreshStudents) await onRefreshStudents(false);
    } catch (err) {
      console.error('Error deleting single makeup:', err);
      alert('보강 삭제 중 오류가 발생했습니다.');
    }
  };

  return {
    activeTab,
    setActiveTab,
    tasks,
    setTasks,
    makeups,
    setMakeups,
    isTaskLoading,
    isMakeupLoading,
    showOnlyMyTasks,
    setShowOnlyMyTasks,
    hiddenTaskIds,
    setHiddenTaskIds,
    isTaskModalOpen,
    setIsTaskModalOpen,
    taskTitle,
    setTaskTitle,
    taskContent,
    setTaskContent,
    taskTargetDate,
    setTaskTargetDate,
    taskAssignee,
    setTaskAssignee,
    isPermanentTask,
    setIsPermanentTask,
    isMakeupModalOpen,
    setIsMakeupModalOpen,
    editMakeupGroup,
    setEditMakeupGroup,
    makeupDate,
    setMakeupDate,
    makeupTime,
    setMakeupTime,
    makeupEndTime,
    setMakeupEndTime,
    makeupType,
    setMakeupType,
    makeupReason,
    setMakeupReason,
    makeupSearch,
    setMakeupSearch,
    selectedStudentIds,
    setSelectedStudentIds,
    makeupGradeFilter,
    setMakeupGradeFilter,
    makeupDayFilter,
    setMakeupDayFilter,
    showOnlyMyStudentsInMakeup,
    setShowOnlyMyStudentsInMakeup,
    courseFilterMode,
    setCourseFilterMode,
    makeupCardSearch,
    setMakeupCardSearch,
    makeupCardPeriod,
    setMakeupCardPeriod,
    makeupCardStartDate,
    setMakeupCardStartDate,
    makeupCardEndDate,
    setMakeupCardEndDate,
    editingMemoId,
    setEditingMemoId,
    editingMemoText,
    setEditingMemoText,
    getMonthlyMakeupCount,
    handleSaveMemo,
    fetchTasks,
    fetchMakeups,
    handleAddTask,
    handleToggleTask,
    handleDeleteTask,
    handleHideTask,
    handleAddMakeups,
    handleOpenEditMakeupModal,
    handleOpenEditGroupMakeup,
    handleMakeupAttendance,
    handleDeleteMakeup,
    handleDeleteGroupMakeups,
    handleDeleteMakeupGroup,
    handleDeleteSingleMakeup,
  };
}
