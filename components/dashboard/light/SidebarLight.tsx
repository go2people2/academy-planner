'use client';

import { useState, useEffect, useMemo } from 'react';
import { 
  LayoutDashboard, Table as TableIcon, Activity, Settings, LogOut, GraduationCap, UserX, UserCog, ArrowLeftRight, UserCircle,
  ChevronLeft, ChevronRight, ChevronDown, Bell, Edit2, Save, X, MessageSquare, Calendar, TrendingUp, Sun, Moon, ClipboardCheck, Zap, AlertTriangle,
  BookOpen, FileText, GripVertical, Library, Film
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { clearAllQuizCartStorage } from '@/lib/quizCartStorage';
import { useRouter, useParams } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { Student, Teacher } from '@/types/dashboard';
import { isFeatureEnabled } from '@/lib/featureFlags';

interface SidebarProps {
  currentUser?: any; // 💡 추가
  viewMode: string;
  setViewMode: (mode: any) => void;
  isViewModeReady?: boolean; // 💡 viewMode 복구 완료 여부
  isFilterReady?: boolean; // 💡 교사/시간 필터 복구 완료 여부
  todayCount: number;
  students: Student[];
  selectedFilter: string;
  setSelectedFilter: (filter: string) => void;
  selectedDays: string[]; 
  setSelectedDays: (days: string[]) => void; 
  isAndFilter: boolean; 
  setIsAndFilter: (val: boolean) => void; 
  academyInfo: any; 
  onUpdateAcademyInfo?: (updates: any) => Promise<void>;
  teachers: Teacher[];
  selectedTeacherId: string;
  setSelectedTeacherId: (id: string) => void;
  isClassroomModeOpen: boolean;
  onStartClass: () => void;
  selectedHour: string;
  setSelectedHour: (hour: string) => void;
  availableHours: number[];
}

const DAYS_SHORT = ['월', '화', '수', '목', '금', '토', '일'];

const DEFAULT_MENU_ORDER = [
  'live', 'board', 'todayTable', 'pdfLibrary', 'digitalLibrary', 'teacherTask', 'studentEdit',
  'progress', 'monthlyChanges', 'examDdayOverview', 'schoolExams', 'exams', 'problemErrors'
];

const formatHour = (hour: number) => {
  if (hour === 999) return '보강/기타';
  const ampm = hour >= 12 ? '오후' : '오전';
  const displayHour = hour > 12 ? hour - 12 : (hour === 0 ? 12 : hour);
  return `${ampm} ${displayHour}:00`;
};

export default function Sidebar({ 
  currentUser,
  viewMode, setViewMode, isViewModeReady = false, isFilterReady = false, todayCount, students, selectedFilter, setSelectedFilter,
  selectedDays, setSelectedDays, isAndFilter, setIsAndFilter, 
  academyInfo, onUpdateAcademyInfo,
  teachers, selectedTeacherId, setSelectedTeacherId,
  isClassroomModeOpen, onStartClass,
  selectedHour, setSelectedHour, availableHours
}: SidebarProps) {
  const router = useRouter();
  const { slug } = useParams();
  const user = currentUser;
  const [theme, setTheme] = useState<'light' | 'dark'>('dark');

  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isMultiMode, setIsMultiMode] = useState(false);
  const [tempNotices, setTempNotices] = useState<any>({});
  const [menuOrder, setMenuOrder] = useState<string[]>(DEFAULT_MENU_ORDER);
  const isAdmin = user?.role === 'admin' || user?.role === 'master';
  const announcements = academyInfo?.announcements || {};

  const activeTeachers = useMemo(() => {
    const activeTeacherIdSet = new Set(
      (students || [])
        .filter(s => !s.is_deleted && s.teacher_id)
        .map(s => s.teacher_id as string)
    );
    return (teachers || []).filter(t => activeTeacherIdSet.has(t.id));
  }, [students, teachers]);

  useEffect(() => {
    // 초기 테마 설정 로드
    const savedTheme = localStorage.getItem('theme');
    const isDarkSystem = window.matchMedia('(prefers-color-scheme: dark)').matches;
    if (savedTheme === 'dark' || (!savedTheme && isDarkSystem)) {
      setTheme('dark');
      document.documentElement.classList.add('dark');
    } else {
      setTheme('light');
      document.documentElement.classList.remove('dark');
    }
  }, []);

  const toggleTheme = () => {
    localStorage.setItem('theme', 'dark');
    document.documentElement.classList.remove('light');
    document.documentElement.classList.add('dark');
    router.push(`/${slug}/dashboard`);
  };

  useEffect(() => {
    if (academyInfo?.announcements) setTempNotices(academyInfo.announcements);
  }, [academyInfo]);

  useEffect(() => {
    if (selectedDays.length === 0) setIsMultiMode(false);
  }, [selectedDays]);

  const handleLogout = async () => {
    localStorage.removeItem('ams_user');
    clearAllQuizCartStorage();
    await supabase.auth.signOut();
    router.push(`/${slug}/login`);
  };

  const toggleDay = (day: string) => {
    if (selectedDays.includes(day)) {
      const newDays = selectedDays.filter(d => d !== day);
      setSelectedDays(newDays);
      if (newDays.length <= 1) setIsMultiMode(false);
    } else {
      if (isMultiMode) setSelectedDays([...selectedDays, day]);
      else setSelectedDays([day]);
    }
  };

  const isAcademyHeaderReady = Boolean(academyInfo?.id && academyInfo?.academy_name);
  const isUserHeaderReady = Boolean(user?.id && user?.name && user?.role);

  const [mountedDate, setMountedDate] = useState<{ monthDay: string; weekday: string } | null>(null);

  useEffect(() => {
    const now = new Date();
    setMountedDate({
      monthDay: now.toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' }),
      weekday: now.toLocaleDateString('ko-KR', { weekday: 'short' }),
    });
  }, []);

  return (
    <aside className="w-52 border-r border-[#edece9] bg-[#f7f7f5] flex flex-col p-3 sticky top-0 h-screen z-30">
      {/* 내비게이션 제어 */}
      <div className="flex items-stretch gap-1 mb-6">
        <button onClick={() => window.history.back()} className="flex-1 py-1.5 rounded-[2px] bg-white border border-[#edece9] text-[#37352f]/70 hover:bg-[#edece9] hover:text-[#37352f] transition-all active:scale-95 group flex items-center justify-center">
          <ChevronLeft size={14} className="group-hover:-translate-x-1 transition-transform" />
        </button>
        <button onClick={() => window.history.forward()} className="flex-1 py-1.5 rounded-[2px] bg-white border border-[#edece9] text-[#37352f]/70 hover:bg-[#edece9] hover:text-[#37352f] transition-all active:scale-95 group flex items-center justify-center">
          <ChevronRight size={14} className="group-hover:translate-x-1 transition-transform" />
        </button>
      </div>

      <div className="mb-6 space-y-4">
        {/* 1. 학원 브랜딩 */}
        <div className="flex items-center gap-2 cursor-pointer min-h-[32px]" onClick={() => setViewMode('board')}>
          <div className="w-8 h-8 bg-[#0c73e8] rounded-[2px] flex items-center justify-center shadow-lg shrink-0">
            <GraduationCap className="text-white" size={18} />
          </div>
          <div className="min-w-0 flex-1">
            {isAcademyHeaderReady ? (
              <>
                <h1 className="text-xs font-black tracking-tight text-[#37352f] leading-tight uppercase truncate">
                  {academyInfo.academy_name}
                </h1>
                <p className="text-[7px] font-bold text-[#0c73e8] tracking-[0.2em] uppercase mt-0.5 truncate">
                  {academyInfo.slug ? `${academyInfo.slug}` : 'Management'}
                </p>
              </>
            ) : (
              <div className="animate-pulse space-y-1 py-0.5">
                <div className="h-2.5 bg-gray-200 rounded w-20" />
                <div className="h-2 bg-blue-100 rounded w-12" />
              </div>
            )}
          </div>
        </div>

        {/* 2 & 3. 날짜 및 사용자 정보 */}
        <div className="flex items-stretch gap-1 min-h-[32px]">
          <div className="flex-[1.2] px-1.5 py-1 bg-white rounded-[2px] border border-[#edece9] flex items-center justify-center gap-1 min-w-0">
            {mountedDate ? (
              <>
                <span className="text-[15px] font-black text-[#37352f] tabular-nums leading-none whitespace-nowrap">{mountedDate.monthDay}</span>
                <span className="text-[13px] font-bold text-[#0c73e8] leading-none whitespace-nowrap">({mountedDate.weekday})</span>
              </>
            ) : (
              <span className="text-[14px] font-medium text-gray-500 tabular-nums leading-none">-</span>
            )}
          </div>
          <div className="flex-1 p-1.5 bg-white rounded-[2px] border border-[#edece9] flex items-center gap-1.5 min-w-0">
            <div className="w-4 h-4 rounded-full bg-blue-50 flex items-center justify-center text-[#0c73e8] shrink-0"><UserCircle size={10} /></div>
            <div className="flex-1 min-w-0">
              {isUserHeaderReady ? (
                <>
                  <p className="text-[12px] font-black text-[#37352f] truncate leading-none">{user.name}</p>
                  <p className="text-[9px] font-bold text-[#37352f]/50 uppercase tracking-tighter mt-0.5">{user.role}</p>
                </>
              ) : (
                <div className="animate-pulse space-y-1 py-0.5">
                  <div className="h-2 bg-gray-200 rounded w-10" />
                  <div className="h-1.5 bg-gray-100 rounded w-8" />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="space-y-6 flex-1 overflow-y-auto custom-scrollbar-v">
        <nav className="space-y-1">
          {/* 상단 독립 퀵 액션: 수업 시작 (LIVE) */}
          <div className="mb-2.5">
            <SidebarLink
              key="live"
              id="live"
              icon={<Zap size={14} className={isClassroomModeOpen ? "text-amber-500 fill-current animate-pulse" : "text-amber-500"} />}
              label="수업 시작 (LIVE)"
              active={isClassroomModeOpen}
              onClick={() => onStartClass()}
              variant="blue"
            />
          </div>

          {/* 주요 운영 메뉴 */}
          <SidebarLink
            key="todayTable"
            id="todayTable"
            icon={<TableIcon size={14} className="text-sky-500" />}
            label="TodaySheet"
            active={isViewModeReady && viewMode === 'todayTable'}
            onClick={() => { setViewMode('todayTable'); setSelectedFilter('All'); }}
            badge={todayCount > 0 ? String(todayCount) : undefined}
          />
          <SidebarLink
            key="board"
            id="board"
            icon={<LayoutDashboard size={14} className="text-purple-500" />}
            label="Overview"
            active={isViewModeReady && viewMode === 'board' && selectedFilter !== 'Discharged'}
            onClick={() => { setViewMode('board'); setSelectedFilter('All'); }}
          />
          <SidebarLink
            key="studentSupport"
            id="studentSupport"
            icon={<UserCog size={14} className="text-amber-600" />}
            label="학생 지원"
            active={isViewModeReady && ['studentSupport', 'studentEdit'].includes(viewMode)}
            onClick={() => { setViewMode('studentSupport'); setSelectedFilter('All'); }}
          />

          {isFeatureEnabled(academyInfo, 'learning_resources') && (
            <SidebarLink
              key="materialsPackage"
              id="materialsPackage"
              icon={<Library size={14} className="text-indigo-500" />}
              label="학습 자료"
              active={isViewModeReady && ['pdfLibrary', 'digitalLibrary'].includes(viewMode)}
              onClick={() => { setViewMode('pdfLibrary'); setSelectedFilter('All'); }}
            />
          )}
          {isFeatureEnabled(academyInfo, 'assessment_tools') && (
            <SidebarLink
              key="assessmentPackage"
              id="assessmentPackage"
              icon={<FileText size={14} className="text-blue-500" />}
              label="평가 관리"
              active={isViewModeReady && ['examDdayOverview', 'schoolExams', 'exams', 'problemErrors'].includes(viewMode)}
              onClick={() => { setViewMode('examDdayOverview'); setSelectedFilter('All'); }}
            />
          )}
          {isFeatureEnabled(academyInfo, 'operations_tools') && (
            <SidebarLink
              key="operationsPackage"
              id="operationsPackage"
              icon={<Activity size={14} className="text-teal-500" />}
              label="운영 관리"
              active={isViewModeReady && ['progress', 'teacherTask'].includes(viewMode)}
              onClick={() => { setViewMode('progress'); setSelectedFilter('All'); }}
            />
          )}
        </nav>
 
        <nav className="space-y-1">
          <div className="flex items-center justify-between mb-2 px-2">
            <h3 className="text-[9px] font-bold text-[#37352f]/45 uppercase tracking-widest">Filter</h3>
          </div>
 
          <div className="px-1 space-y-3">
            <div className="space-y-1.5 w-full">
              <div className="flex bg-[#edece9]/50 rounded-[2px] p-0.5 border border-[#edece9] w-full">
                {[
                  { label: 'ALL', key: 'All' }, { label: '고', key: '고' }, { label: '중', key: '중' }, { label: '초', key: '초' }
                ].map((g) => {
                  const isActive = selectedFilter === g.key || (g.key !== 'All' && selectedFilter.startsWith(g.key));
                  return (
                    <button 
                       key={g.key} 
                       onClick={() => {
                         if (g.key === 'All') {
                           setSelectedFilter('All');
                         } else {
                           setSelectedFilter(g.key);
                         }
                       }} 
                       className={`flex-1 flex flex-col items-center py-1 rounded-[1px] transition-all ${isActive ? 'bg-[#0c73e8] text-white shadow-sm' : 'text-[#37352f]/60 hover:text-[#37352f]'}`}
                    >
                      <span className="text-[9px] font-black uppercase">{g.label}</span>
                      <span className={`text-[7px] font-bold opacity-80 ${isActive ? 'text-white/90' : 'text-[#37352f]/50'}`}>
                        {g.key === 'All' ? students.filter(s => !s.is_deleted).length : students.filter(s => !s.is_deleted && s.grade.includes(g.key)).length}
                      </span>
                    </button>
                  );
                })}
              </div>
 
              {/* 💡 세부 학년 폴더형 칩 필터 애니메이션 */}
              <AnimatePresence initial={false}>
                {['초', '중', '고'].some(key => selectedFilter.startsWith(key)) && (
                  <motion.div 
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    className="overflow-hidden w-full pt-1"
                  >
                    {selectedFilter.startsWith('초') && (
                      <div className="grid grid-cols-6 gap-1">
                        {['1', '2', '3', '4', '5', '6'].map(num => {
                          const gradeKey = `초${num}`;
                          const isSubActive = selectedFilter === gradeKey;
                          return (
                            <button
                              key={num}
                              onClick={() => setSelectedFilter(isSubActive ? '초' : gradeKey)}
                              className={`h-[20px] rounded-[2px] text-[8px] font-black transition-all ${
                                isSubActive 
                                  ? 'bg-[#0c73e8] text-white border border-[#0c73e8] shadow-md' 
                                  : 'bg-white border border-[#edece9] text-[#37352f]/70 hover:bg-[#edece9]/55'
                              }`}
                            >
                              {num}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {selectedFilter.startsWith('중') && (
                      <div className="grid grid-cols-3 gap-1">
                        {['1', '2', '3'].map(num => {
                          const gradeKey = `중${num}`;
                          const isSubActive = selectedFilter === gradeKey;
                          return (
                            <button
                              key={num}
                              onClick={() => setSelectedFilter(isSubActive ? '중' : gradeKey)}
                              className={`h-[20px] rounded-[2px] text-[8px] font-black transition-all ${
                                isSubActive 
                                  ? 'bg-[#0c73e8] text-white border border-[#0c73e8] shadow-md' 
                                  : 'bg-white border border-[#edece9] text-[#37352f]/70 hover:bg-[#edece9]/55'
                              }`}
                            >
                              {num}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {selectedFilter.startsWith('고') && (
                      <div className="grid grid-cols-3 gap-1">
                        {['1', '2', '3'].map(num => {
                          const gradeKey = `고${num}`;
                          const isSubActive = selectedFilter === gradeKey;
                          return (
                            <button
                              key={num}
                              onClick={() => setSelectedFilter(isSubActive ? '고' : gradeKey)}
                              className={`h-[20px] rounded-[2px] text-[8px] font-black transition-all ${
                                isSubActive 
                                  ? 'bg-[#0c73e8] text-white border border-[#0c73e8] shadow-md' 
                                  : 'bg-white border border-[#edece9] text-[#37352f]/70 hover:bg-[#edece9]/55'
                              }`}
                            >
                              {num}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
 
            {/* 💡 요일 필터: 전교생을 조회하는 '학생 지원(studentSupport)' 메뉴에서만 노출 */}
            {['studentSupport', 'studentEdit'].includes(viewMode) && (
              <div className="space-y-2">
                <div className="flex gap-[3px] w-full">
                  {DAYS_SHORT.map((day) => {
                    const isActive = selectedDays.includes(day);
                    return (
                      <button key={day} onClick={() => toggleDay(day)} className={`flex-1 h-[22px] rounded-[2px] text-[9px] font-black transition-all border ${isActive ? 'bg-[#0c73e8] border-[#0c73e8] text-white shadow-sm' : 'bg-white border-[#edece9] text-[#37352f] hover:bg-[#edece9]/45'}`}>{day}</button>
                    );
                  })}
                </div>
                {selectedDays.length > 0 && (
                  <div className="flex items-center justify-between px-0.5">
                    <div className="flex items-center gap-0.5 bg-[#edece9]/50 p-0.5 rounded-[2px] border border-[#edece9]">
                      <button onClick={() => { setIsAndFilter(true); setIsMultiMode(true); }} className={`px-1.5 py-0.5 rounded-[1px] text-[7px] font-black transition-all ${isMultiMode && isAndFilter ? 'bg-[#0c73e8] text-white shadow-sm' : 'text-[#37352f]/60 hover:text-[#37352f]'}`}>AND</button>
                      <button onClick={() => { setIsAndFilter(false); setIsMultiMode(true); }} className={`px-1.5 py-0.5 rounded-[1px] text-[7px] font-black transition-all ${isMultiMode && !isAndFilter ? 'bg-[#0c73e8] text-white shadow-sm' : 'text-[#37352f]/60 hover:text-[#37352f]'}`}>OR</button>
                    </div>
                    <button onClick={() => { setSelectedDays([]); setIsAndFilter(false); setIsMultiMode(false); }} className="text-blue-600 hover:text-blue-500 lowercase font-bold tracking-normal text-[8px] px-1">reset</button>
                  </div>
                )}
              </div>
            )}
 
            {isAdmin && (
              <div className="pt-1">
                <div className="relative group">
                  {!isFilterReady ? (
                    <div className="w-full bg-white border border-[#edece9] rounded-[2px] py-2 px-3 h-[30px] flex items-center">
                      <div className="h-2.5 w-24 bg-[#edece9] rounded animate-pulse" />
                    </div>
                  ) : (
                    <select
                      value={selectedTeacherId}
                      onChange={(e) => setSelectedTeacherId(e.target.value)}
                      className="w-full bg-white border border-[#edece9] rounded-[2px] py-2 px-3 text-[10px] font-black text-[#37352f] outline-none appearance-none cursor-pointer hover:bg-[#edece9]/30 transition-all"
                    >
                      <option value="All" className="bg-white text-[#37352f]">All Teachers (전체 교사)</option>
                      {activeTeachers.map((t, idx) => <option key={t.id || idx} value={t.id} className="bg-white text-[#37352f]">{t.name} 선생님</option>)}
                    </select>
                  )}
                  <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-[#37352f]/60 group-hover:text-blue-500 transition-colors"><UserCircle size={12} /></div>
                </div>
              </div>
            )}
 
            {/* 💡 시작 시간대 필터 추가 */}
            <div className="pt-1">
              <div className="relative group">
                {!isFilterReady ? (
                  <div className="w-full bg-white border border-[#edece9] rounded-[2px] py-2 px-3 h-[30px] flex items-center">
                    <div className="h-2.5 w-20 bg-[#edece9] rounded animate-pulse" />
                  </div>
                ) : (
                  <select
                    value={selectedHour}
                    onChange={(e) => setSelectedHour(e.target.value)}
                    className="w-full bg-white border border-[#edece9] rounded-[2px] py-2 px-3 text-[10px] font-black text-[#37352f] outline-none appearance-none cursor-pointer hover:bg-[#edece9]/30 transition-all"
                  >
                    <option value="All" className="bg-white text-[#37352f]">All Times (전체 시간)</option>
                    {availableHours.map((h, idx) => <option key={h || idx} value={String(h)} className="bg-white text-[#37352f]">{formatHour(h)}</option>)}
                  </select>
                )}
                <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-[#37352f]/60 group-hover:text-blue-500 transition-colors">
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                </div>
              </div>
            </div>
          </div>
        </nav>
      </div>
 
      <div className="pt-4 border-t border-[#edece9] space-y-1">
        {/* 테마 토글 버튼 */}
        <button onClick={toggleTheme} className="w-full flex items-center gap-2 px-3 py-2 rounded-[2px] text-[#37352f]/70 hover:bg-[#edece9] hover:text-[#37352f] transition-all group font-bold" title="Dark Mode로 전환">
          <Sun size={14} className="text-amber-500 group-hover:animate-bounce" />
          <span className="text-[11px]">Light Mode</span>
        </button>
 
        <SidebarLink icon={<Settings size={14} />} label="Settings" active={isViewModeReady && viewMode === 'settings'} onClick={() => { setViewMode('settings'); setSelectedFilter('All'); }} />
        <button onClick={handleLogout} className="w-full flex items-center gap-2 px-3 py-2 rounded-[2px] text-[#37352f]/70 hover:bg-red-50 hover:text-red-650 transition-all group font-bold">
          <LogOut size={14} />
          <span className="text-[11px]">Log Out</span>
        </button>
      </div>
    </aside>
  );
}
 

function SidebarLink({ id, icon, label, active = false, onClick, badge, variant, isDragging, onDragStart, onDragOver, onDragEnd }: any) {
  const isBlueVariant = variant === 'blue';
  return (
    <div
      onClick={onClick}
      className={`relative flex items-center gap-2 px-3 py-2 rounded-[2px] cursor-pointer transition-all group ${
        active
          ? 'bg-[#edece9] text-[#37352f] font-extrabold shadow-sm'
          : isBlueVariant
            ? 'bg-blue-50 border border-blue-200 text-blue-600 hover:bg-blue-600 hover:text-white shadow-sm'
            : 'text-[#37352f]/80 hover:bg-[#edece9]/50 hover:text-[#37352f]'
      }`}
    >
      <span className={(active || isBlueVariant) ? 'text-[#37352f]' : 'text-[#37352f]/70 group-hover:text-[#37352f] transition-colors'}>{icon}</span>
      <span className={`font-bold text-[11px] tracking-tight ${active ? 'text-[#37352f]' : 'text-[#37352f]/80 group-hover:text-[#37352f] transition-colors'}`}>{label}</span>
      {badge && <span className="ml-auto bg-red-600 text-white text-[8px] font-black px-1.5 py-0.5 rounded ring-2 ring-[#f7f7f5]">{badge}</span>}
    </div>
  );
}
