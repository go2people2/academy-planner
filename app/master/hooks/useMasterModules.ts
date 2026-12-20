'use client';

import { useState, useCallback, useMemo } from 'react';
import { supabase } from '@/lib/supabase';
import { AcademyModuleOverview, ModuleStatus, ActivationCode, LicenseStatus } from '@/types/modules';
import type { HokmaLicenseEditorState } from '../components/HokmaLicenseSection';

export interface AmfModuleEditorState {
  status: ModuleStatus;
  maxDevices: number;
  onStatusChange: (status: ModuleStatus) => void;
  onMaxDevicesChange: (count: number) => void;
  licenseEditor: HokmaLicenseEditorState;
}

export function useMasterModules(isAuthorized: boolean) {
  const [moduleOverviews, setModuleOverviews] = useState<AcademyModuleOverview[]>([]);
  const [isLoadingModules, setIsLoadingModules] = useState(false);
  const [moduleError, setModuleError] = useState('');

  // 필터 상태
  const [filterModule, setFilterModule] = useState<'all' | 'hokma_active' | 'hokma_pending'>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | 'active' | 'inactive'>('all');

  // 모달 제어 상태
  const [selectedAcademy, setSelectedAcademy] = useState<AcademyModuleOverview | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  // 모듈 수정 폼 상태
  const [editAmsStatus, setEditAmsStatus] = useState<ModuleStatus>('active');
  const [editHokmaStatus, setEditHokmaStatus] = useState<ModuleStatus>('inactive');
  const [editHokmaMaxDevices, setEditHokmaMaxDevices] = useState(1);
  const [editLicenseStatus, setEditLicenseStatus] = useState<LicenseStatus>('active');
  const [editLicenseExpiresAt, setEditLicenseExpiresAt] = useState<string | null>(null);
  const [editGracePeriodDays, setEditGracePeriodDays] = useState(7);
  const [editAutoExtendSession, setEditAutoExtendSession] = useState(false);
  const [editAmfStatus, setEditAmfStatus] = useState<ModuleStatus>('inactive');
  const [editAmfMaxDevices, setEditAmfMaxDevices] = useState(1);
  const [editAmfLicenseStatus, setEditAmfLicenseStatus] = useState<LicenseStatus>('active');
  const [editAmfLicenseExpiresAt, setEditAmfLicenseExpiresAt] = useState<string | null>(null);
  const [editAmfGracePeriodDays, setEditAmfGracePeriodDays] = useState(7);
  const [isSavingStatus, setIsSavingStatus] = useState(false);

  // 설치 코드 발급 상태
  const [issuedCodeInfo, setIssuedCodeInfo] = useState<{ code: string; expires_at: string; prefix: string; module_code?: 'hokmanote' | 'amf' } | null>(null);
  const [isIssuingCode, setIsIssuingCode] = useState(false);
  const [activationCodes, setActivationCodes] = useState<ActivationCode[]>([]);
  const [isLoadingCodes, setIsLoadingCodes] = useState(false);
  const [isRevokingCodeId, setIsRevokingCodeId] = useState<string | null>(null);
  const [revealingCodeId, setRevealingCodeId] = useState<string | null>(null);

  // 설치 링크 상태
  const [installUrl, setInstallUrl] = useState<string>('');
  const [isInstallUrlConfigured, setIsInstallUrlConfigured] = useState<boolean>(false);

  // 기기 해제 처리 상태
  const [isRevokingDevice, setIsRevokingDevice] = useState(false);

  // 기기 세션 연장 처리 상태
  const [isExtendingSessionId, setIsExtendingSessionId] = useState<string | null>(null);

  // 1. 모듈 현황 목록 조회
  const fetchModuleOverviews = useCallback(async () => {
    if (!isAuthorized) return;
    setIsLoadingModules(true);
    setModuleError('');
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token || '';

      const res = await fetch('/api/master/modules', {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || '모듈 현황 조회 실패');
      }
      setModuleOverviews(data.academies || []);
    } catch (err: any) {
      console.error('Fetch module overviews error:', err);
      setModuleError(err.message || '데이터를 불러오는 중 오류가 발생했습니다.');
    } finally {
      setIsLoadingModules(false);
    }
  }, [isAuthorized]);

  // 1-1. 특정 학원의 설치 코드 목록 조회 (plain_code 미포함, 메타데이터만)
  const fetchActivationCodes = useCallback(async (academyId: string) => {
    setIsLoadingCodes(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token || '';

      const res = await fetch(`/api/master/activation-codes?academy_id=${academyId}`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setActivationCodes(data.codes || []);
        setIsInstallUrlConfigured(Boolean(data.install_url_configured));
        setInstallUrl(data.install_url || '');
      } else {
        setActivationCodes([]);
      }
    } catch (err) {
      console.error('Fetch activation codes error:', err);
      setActivationCodes([]);
    } finally {
      setIsLoadingCodes(false);
    }
  }, []);

  // 2. 모달 열기
  const openModuleModal = useCallback((academy: AcademyModuleOverview) => {
    setSelectedAcademy(academy);
    setEditAmsStatus(academy.ams_status);
    setEditHokmaStatus(academy.hokmanote_status);
    setEditHokmaMaxDevices(academy.hokmanote_max_devices || 1);
    setEditLicenseStatus(academy.hokmanote_license?.stored_status || 'active');
    setEditLicenseExpiresAt(academy.hokmanote_license?.expires_at ?? null);
    setEditGracePeriodDays(academy.hokmanote_license?.grace_period_days ?? 7);
    setEditAutoExtendSession(Boolean(academy.hokmanote_auto_extend_session));
    setEditAmfStatus(academy.amf_status || 'inactive');
    setEditAmfMaxDevices(academy.amf_max_devices || 1);
    setEditAmfLicenseStatus(academy.amf_license?.stored_status || 'active');
    setEditAmfLicenseExpiresAt(academy.amf_license?.expires_at ?? null);
    setEditAmfGracePeriodDays(academy.amf_license?.grace_period_days ?? 7);
    setIssuedCodeInfo(null);
    setIsModalOpen(true);
    fetchActivationCodes(academy.id);
  }, [fetchActivationCodes]);

  // 3. 모달 닫기
  const closeModuleModal = useCallback(() => {
    setIsModalOpen(false);
    setSelectedAcademy(null);
    setIssuedCodeInfo(null);
    setActivationCodes([]);
  }, []);

  const handleHokmaStatusSelect = useCallback((nextStatus: ModuleStatus) => {
    setEditHokmaStatus(nextStatus);
    if (nextStatus === 'suspended') {
      setEditLicenseStatus('suspended');
    } else if (nextStatus === 'trial') {
      setEditLicenseStatus('trial');
    } else if (nextStatus === 'active' && editLicenseStatus === 'suspended') {
      setEditLicenseStatus('active');
    }
  }, [editLicenseStatus]);

  const handleLicenseStatusSelect = useCallback((nextLicStatus: LicenseStatus) => {
    setEditLicenseStatus(nextLicStatus);
    if (nextLicStatus === 'suspended') {
      setEditHokmaStatus('suspended');
    } else if (editHokmaStatus === 'suspended') {
      setEditHokmaStatus('active');
    }
  }, [editHokmaStatus]);

  const handleAmfStatusSelect = useCallback((nextStatus: ModuleStatus) => {
    setEditAmfStatus(nextStatus);
    if (nextStatus === 'suspended') {
      setEditAmfLicenseStatus('suspended');
    } else if (nextStatus === 'trial') {
      setEditAmfLicenseStatus('trial');
    } else if (nextStatus === 'active' && editAmfLicenseStatus === 'suspended') {
      setEditAmfLicenseStatus('active');
    }
  }, [editAmfLicenseStatus]);

  const handleAmfLicenseStatusSelect = useCallback((nextLicStatus: LicenseStatus) => {
    setEditAmfLicenseStatus(nextLicStatus);
    if (nextLicStatus === 'suspended') {
      setEditAmfStatus('suspended');
    } else if (editAmfStatus === 'suspended') {
      setEditAmfStatus('active');
    }
  }, [editAmfStatus]);

  // 4. 모듈 상태 저장 (AMS & HokmaNote & AMF)
  const handleSaveModuleStatus = useCallback(async () => {
    if (!selectedAcademy) return;
    if (editLicenseStatus === 'trial' && !editLicenseExpiresAt) {
      alert('체험판(trial) 상태에서는 만료일(expires_at)을 반드시 지정해야 합니다.');
      return;
    }
    if (editLicenseStatus === 'expired' && !editLicenseExpiresAt) {
      alert('만료(expired) 상태에서는 만료일(expires_at)을 지정해 주세요.');
      return;
    }
    if (editAmfStatus !== 'inactive' && editAmfLicenseStatus === 'trial' && !editAmfLicenseExpiresAt) {
      alert('AMF 체험판(trial) 상태에서는 만료일을 반드시 지정해야 합니다.');
      return;
    }
    if (editAmfStatus !== 'inactive' && editAmfLicenseStatus === 'expired' && !editAmfLicenseExpiresAt) {
      alert('AMF 만료(expired) 상태에서는 만료일을 지정해 주세요.');
      return;
    }

    setIsSavingStatus(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token || '';

      // 1) AMS 상태 저장
      const resAms = await fetch('/api/master/modules', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          academy_id: selectedAcademy.id,
          module_code: 'ams',
          status: editAmsStatus,
        }),
      });
      const dataAms = await resAms.json();
      if (!dataAms.success) throw new Error(dataAms.error);

      // 2) HokmaNote 상태 및 라이선스 저장
      const resHokma = await fetch('/api/master/modules', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          academy_id: selectedAcademy.id,
          module_code: 'hokmanote',
          status: editHokmaStatus,
          max_devices: editHokmaMaxDevices,
          license_status: editLicenseStatus,
          license_expires_at: editLicenseExpiresAt,
          grace_period_days: editGracePeriodDays,
          auto_extend_session: editAutoExtendSession,
        }),
      });
      const dataHokma = await resHokma.json();
      if (!dataHokma.success) throw new Error(dataHokma.error);

      // 3) AMF 상태 및 라이선스 저장
      const resAmf = await fetch('/api/master/modules', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          academy_id: selectedAcademy.id,
          module_code: 'amf',
          status: editAmfStatus,
          max_devices: editAmfMaxDevices,
          license_status: editAmfLicenseStatus,
          license_expires_at: editAmfLicenseExpiresAt,
          grace_period_days: editAmfGracePeriodDays,
        }),
      });
      const dataAmf = await resAmf.json();
      if (!dataAmf.success) throw new Error(dataAmf.error);

      alert('모듈 사용 권한 및 라이선스가 저장되었습니다.');
      await fetchModuleOverviews();
      closeModuleModal();
    } catch (err: any) {
      alert(`저장 실패: ${err.message}`);
    } finally {
      setIsSavingStatus(false);
    }
  }, [
    selectedAcademy,
    editAmsStatus,
    editHokmaStatus,
    editHokmaMaxDevices,
    editLicenseStatus,
    editLicenseExpiresAt,
    editGracePeriodDays,
    editAutoExtendSession,
    editAmfStatus,
    editAmfMaxDevices,
    editAmfLicenseStatus,
    editAmfLicenseExpiresAt,
    editAmfGracePeriodDays,
    fetchModuleOverviews,
    closeModuleModal,
  ]);

  // 5. 설치 코드 발급 (HokmaNote / AMF 공통, forceReissue 및 expectedActiveCodeId 옵션 지원)
  const handleIssueActivationCode = useCallback(async (
    forceReissue = false,
    expectedActiveCodeId?: string,
    moduleCode: 'hokmanote' | 'amf' = 'hokmanote'
  ) => {
    if (!selectedAcademy) return;
    setIsIssuingCode(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token || '';

      const res = await fetch('/api/master/activation-codes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          academy_id: selectedAcademy.id,
          module_code: moduleCode,
          force_reissue: forceReissue,
          expected_active_code_id: expectedActiveCodeId || null,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        if (data.error_code === 'ACTIVE_CODE_ALREADY_EXISTS') {
          const existingId = data.existing_code_id;
          const doReissue = confirm(
            '이미 사용 가능한 설치 코드가 발급되어 있습니다.\n\n기존 코드를 폐기하고 새 설치 코드를 재발급하시겠습니까?'
          );
          if (doReissue) {
            // 원자적 재발급: 확인했던 기존 코드 ID를 expected_active_code_id로 전달
            await handleIssueActivationCode(true, existingId, moduleCode);
            return;
          }
          return;
        }
        if (data.error_code === 'ACTIVE_CODE_CHANGED' || data.error_code === 'ACTIVE_CODE_NOT_FOUND') {
          alert(data.error || '설치 코드 상태가 변경되었습니다. 최신 코드를 목록에서 확인해 주세요.');
          await fetchActivationCodes(selectedAcademy.id);
          return;
        }
        throw new Error(data.error || '설치 코드 발급 실패');
      }

      setIssuedCodeInfo({
        code: data.code,
        expires_at: data.expires_at,
        prefix: data.prefix,
        module_code: moduleCode,
      });

      // 발급 후 코드 목록 새로고침
      await fetchActivationCodes(selectedAcademy.id);
    } catch (err: any) {
      alert(`코드 발급 실패: ${err.message}`);
    } finally {
      setIsIssuingCode(false);
    }
  }, [selectedAcademy, fetchActivationCodes]);

  // 5-1. 설치 코드 즉시 폐기 (Revoke)
  const handleRevokeActivationCode = useCallback(async (codeId: string) => {
    if (!selectedAcademy) return;
    if (!confirm('이 설치 코드를 즉시 폐기하시겠습니까? 폐기된 코드는 더 이상 사용할 수 없습니다.')) {
      return;
    }
    setIsRevokingCodeId(codeId);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token || '';

      const res = await fetch('/api/master/activation-codes', {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ code_id: codeId }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || '코드 폐기 실패');
      }

      // 만약 방금 노출 중이던 코드가 폐기된 것이라면 노출 정보도 해제
      if (issuedCodeInfo) {
        setIssuedCodeInfo(null);
      }

      // 목록 새로고침
      await fetchActivationCodes(selectedAcademy.id);
    } catch (err: any) {
      alert(`코드 폐기 실패: ${err.message}`);
    } finally {
      setIsRevokingCodeId(null);
    }
  }, [selectedAcademy, issuedCodeInfo, fetchActivationCodes]);

  // 5-2. 특정 코드의 원문 복호화 조회 (Reveal)
  const handleRevealCode = useCallback(async (codeId: string): Promise<string | null> => {
    setRevealingCodeId(codeId);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token || '';

      const res = await fetch('/api/master/activation-codes/reveal', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ code_id: codeId }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        alert(data.error || '코드 원문 조회에 실패했습니다.');
        return null;
      }

      // 해당 코드의 plain_code를 로컬 목록 상태에 반영
      setActivationCodes((prev) =>
        prev.map((c) => (c.id === codeId ? { ...c, plain_code: data.code } : c))
      );

      // 상단 활성 코드 카드에도 동기화
      setIssuedCodeInfo({
        code: data.code,
        expires_at: data.expires_at,
        prefix: data.code.substring(0, 7),
      });

      return data.code;
    } catch (err: any) {
      alert(`코드 복호화 실패: ${err.message}`);
      return null;
    } finally {
      setRevealingCodeId(null);
    }
  }, []);

  // 6. 등록 기기 원격 해제 (Revoke)
  const handleRevokeDevice = useCallback(async (deviceId: string) => {
    if (!confirm('정말 해당 Mac 기기 등록을 해제하시겠습니까? 해당 기기의 HokmaNote는 즉시 미등록 상태로 차단됩니다.')) {
      return;
    }
    setIsRevokingDevice(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token || '';

      const res = await fetch(`/api/master/devices/${deviceId}/revoke`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ reason: '관리자 수동 해제' }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || '기기 해제 실패');
      }

      alert('기기 등록이 해제되었습니다.');
      await fetchModuleOverviews();
      closeModuleModal();
    } catch (err: any) {
      alert(`기기 해제 실패: ${err.message}`);
    } finally {
      setIsRevokingDevice(false);
    }
  }, [fetchModuleOverviews, closeModuleModal]);

  // 6-1. 기기 세션 30일 연장 처리
  const handleExtendSession = useCallback(async (deviceId: string, sessionId: string, expectedExpiresAt: string) => {
    if (!confirm('해당 기기의 인증 기간을 30일 연장하시겠습니까?')) return;
    setIsExtendingSessionId(sessionId);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token || '';

      const res = await fetch(`/api/master/devices/${deviceId}/extend-session`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          session_id: sessionId,
          expected_expires_at: expectedExpiresAt,
          reason: '관리자 30일 기간 연장',
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || '세션 연장에 실패했습니다.');
      }

      alert('기기 인증 기간이 30일 연장되었습니다.');
      await fetchModuleOverviews();
      if (selectedAcademy) {
        setSelectedAcademy(prev => {
          if (!prev) return null;
          return {
            ...prev,
            registered_devices: prev.registered_devices.map(d => {
              if (d.id === deviceId && d.session) {
                const newExp = data.new_expires_at;
                const newExpTime = new Date(newExp).getTime();
                return {
                  ...d,
                  session: {
                    ...d.session,
                    expires_at: newExp,
                    is_expired: newExpTime <= Date.now(),
                    days_remaining: Math.ceil((newExpTime - Date.now()) / (1000 * 60 * 60 * 24)),
                  },
                };
              }
              return d;
            }),
          };
        });
      }
    } catch (err: any) {
      console.error('Extend session error:', err);
      alert(err.message || '세션 연장 처리 중 오류가 발생했습니다.');
    } finally {
      setIsExtendingSessionId(null);
    }
  }, [fetchModuleOverviews, selectedAcademy]);

  // 7. 필터링된 학원 목록 계산
  const filteredOverviews = useMemo(() => {
    return moduleOverviews.filter((ac) => {
      // 1) 모듈 필터
      if (filterModule === 'hokma_active' && ac.hokmanote_status !== 'active') return false;
      if (filterModule === 'hokma_pending' && ac.hokmanote_status !== 'pending_setup') return false;

      // 2) 상태 필터
      if (filterStatus === 'active' && ac.ams_status !== 'active') return false;
      if (filterStatus === 'inactive' && ac.ams_status !== 'inactive') return false;

      return true;
    });
  }, [moduleOverviews, filterModule, filterStatus]);

  // 8. 요약 통계 계산 (H 플래너 제외 집계)
  const summaryStats = useMemo(() => {
    const validAcademies = moduleOverviews.filter((a) => a.slug !== 'hplan');
    const amsActiveCount = validAcademies.filter((a) => a.ams_status === 'active').length;
    const hokmaActiveCount = validAcademies.filter((a) => a.hokmanote_status === 'active').length;
    const hokmaPendingCount = validAcademies.filter((a) => a.hokmanote_status === 'pending_setup').length;

    return {
      total: validAcademies.length,
      amsActive: amsActiveCount,
      hokmaActive: hokmaActiveCount,
      hokmaPending: hokmaPendingCount,
    };
  }, [moduleOverviews]);

  const hokmaLicenseEditor: HokmaLicenseEditorState = useMemo(() => ({
    status: editLicenseStatus,
    effectiveStatus: selectedAcademy?.hokmanote_license?.status || editLicenseStatus,
    expiresAt: editLicenseExpiresAt,
    gracePeriodDays: editGracePeriodDays,
    autoExtendSession: editAutoExtendSession,
    onStatusChange: handleLicenseStatusSelect,
    onExpiresAtChange: setEditLicenseExpiresAt,
    onGracePeriodDaysChange: setEditGracePeriodDays,
    onAutoExtendSessionChange: setEditAutoExtendSession,
  }), [
    editLicenseStatus,
    selectedAcademy,
    editLicenseExpiresAt,
    editGracePeriodDays,
    editAutoExtendSession,
    handleLicenseStatusSelect,
  ]);

  const amfEditor: AmfModuleEditorState = useMemo(() => ({
    status: editAmfStatus,
    maxDevices: editAmfMaxDevices,
    onStatusChange: handleAmfStatusSelect,
    onMaxDevicesChange: setEditAmfMaxDevices,
    licenseEditor: {
      status: editAmfLicenseStatus,
      effectiveStatus: selectedAcademy?.amf_license?.status || editAmfLicenseStatus,
      expiresAt: editAmfLicenseExpiresAt,
      gracePeriodDays: editAmfGracePeriodDays,
      onStatusChange: handleAmfLicenseStatusSelect,
      onExpiresAtChange: setEditAmfLicenseExpiresAt,
      onGracePeriodDaysChange: setEditAmfGracePeriodDays,
    },
  }), [
    editAmfStatus,
    editAmfMaxDevices,
    editAmfLicenseStatus,
    selectedAcademy,
    editAmfLicenseExpiresAt,
    editAmfGracePeriodDays,
    handleAmfStatusSelect,
    handleAmfLicenseStatusSelect,
  ]);

  return {
    moduleOverviews: filteredOverviews,
    isLoadingModules,
    moduleError,
    fetchModuleOverviews,
    filterModule,
    setFilterModule,
    filterStatus,
    setFilterStatus,
    selectedAcademy,
    isModalOpen,
    openModuleModal,
    closeModuleModal,
    editAmsStatus,
    setEditAmsStatus,
    editHokmaStatus,
    setEditHokmaStatus: handleHokmaStatusSelect,
    editHokmaMaxDevices,
    setEditHokmaMaxDevices,
    hokmaLicenseEditor,
    amfEditor,
    isSavingStatus,
    handleSaveModuleStatus,
    issuedCodeInfo,
    setIssuedCodeInfo,
    isIssuingCode,
    handleIssueActivationCode,
    activationCodes,
    isLoadingCodes,
    isRevokingCodeId,
    handleRevokeActivationCode,
    revealingCodeId,
    handleRevealCode,
    installUrl,
    isInstallUrlConfigured,
    isRevokingDevice,
    handleRevokeDevice,
    isExtendingSessionId,
    handleExtendSession,
    summaryStats,
  };
}
