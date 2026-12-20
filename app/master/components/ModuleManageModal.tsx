'use client';

import React from 'react';
import { AcademyModuleOverview, ModuleStatus, ActivationCode } from '@/types/modules';
import { motion } from 'framer-motion';
import { X, ShieldCheck, Loader2 } from 'lucide-react';
import { HokmaActivationSection } from './HokmaActivationSection';
import { RegisteredDevicesSection } from './RegisteredDevicesSection';
import { HokmaLicenseSection, HokmaLicenseEditorState } from './HokmaLicenseSection';
import type { AmfModuleEditorState } from '../hooks/useMasterModules';

interface ModuleManageModalProps {
  academy: AcademyModuleOverview | null;
  isOpen: boolean;
  onClose: () => void;
  editAmsStatus: ModuleStatus;
  onEditAmsStatusChange: (status: ModuleStatus) => void;
  editHokmaStatus: ModuleStatus;
  onEditHokmaStatusChange: (status: ModuleStatus) => void;
  editHokmaMaxDevices: number;
  onEditHokmaMaxDevicesChange: (count: number) => void;
  hokmaLicenseEditor: HokmaLicenseEditorState;
  amfEditor?: AmfModuleEditorState;
  isSavingStatus: boolean;
  onSaveStatus: () => void;
  issuedCodeInfo: { code: string; expires_at: string; prefix: string; module_code?: 'hokmanote' | 'amf' } | null;
  isIssuingCode: boolean;
  onIssueCode: (forceReissue?: boolean, expectedActiveCodeId?: string, moduleCode?: 'hokmanote' | 'amf') => void;
  activationCodes: ActivationCode[];
  isLoadingCodes: boolean;
  isRevokingCodeId: string | null;
  onRevokeCode: (codeId: string) => void;
  revealingCodeId: string | null;
  onRevealCode: (codeId: string) => Promise<string | null>;
  installUrl: string;
  isInstallUrlConfigured: boolean;
  isRevokingDevice: boolean;
  onRevokeDevice: (deviceId: string) => void;
  isExtendingSessionId?: string | null;
  onExtendSession?: (deviceId: string, sessionId: string, expectedExpiresAt: string) => void;
}

export const ModuleManageModal: React.FC<ModuleManageModalProps> = ({
  academy,
  isOpen,
  onClose,
  editAmsStatus,
  onEditAmsStatusChange,
  editHokmaStatus,
  onEditHokmaStatusChange,
  editHokmaMaxDevices,
  onEditHokmaMaxDevicesChange,
  hokmaLicenseEditor,
  amfEditor,
  isSavingStatus,
  onSaveStatus,
  issuedCodeInfo,
  isIssuingCode,
  onIssueCode,
  activationCodes,
  isLoadingCodes,
  isRevokingCodeId,
  onRevokeCode,
  revealingCodeId,
  onRevealCode,
  installUrl,
  isInstallUrlConfigured,
  isRevokingDevice,
  onRevokeDevice,
  isExtendingSessionId,
  onExtendSession,
}) => {
  if (!isOpen || !academy) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 8 }}
        onClick={(e) => e.stopPropagation()}
        className="bg-[#121212] border border-white/10 rounded-sm max-w-xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden text-white"
      >
        {/* 헤더 */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4 bg-[#141414] shrink-0">
          <div>
            <h3 className="text-sm font-black text-white flex items-center gap-2">
              <span>{academy.academy_name}</span>
              <span className="text-xs text-gray-500 font-mono font-normal">/{academy.slug}</span>
            </h3>
            <span className="text-[10px] text-blue-400 font-bold uppercase tracking-wider block mt-0.5">
              Hokma 제품군 모듈 및 기기 관리
            </span>
            <span className="text-[11px] text-gray-300 font-mono block mt-1">
              원장 ID:{' '}
              {academy.admin_accounts && academy.admin_accounts.length > 0
                ? academy.admin_accounts
                    .map((a) => (a.name ? `${a.login_id} (${a.name})` : a.login_id))
                    .join(', ')
                : '미등록'}
            </span>
          </div>
          <button
            onClick={onClose}
            aria-label="닫기"
            className="text-gray-400 hover:text-white p-1 rounded hover:bg-white/5 transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* 본문 스크롤 영역 (하단 닫기 영역과 여백 분리) */}
        <div className="flex-1 overflow-y-auto p-5 pb-8 space-y-6 custom-scrollbar-v text-xs">
          {/* 섹션 1: 모듈별 사용 권한 설정 */}
          <div className="space-y-3 bg-white/[0.02] border border-white/5 p-4 rounded-sm">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-black uppercase tracking-wider text-gray-300 flex items-center gap-1.5">
                <ShieldCheck size={14} className="text-blue-400" />
                <span>1. 모듈별 사용 권한 설정</span>
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              {/* AMS 플래너 */}
              <div className="space-y-1">
                <label className="text-[10px] text-gray-400 font-bold block">AMS 학원 플래너</label>
                <select
                  value={editAmsStatus}
                  onChange={(e) => onEditAmsStatusChange(e.target.value as ModuleStatus)}
                  className="w-full bg-black/60 border border-white/10 rounded-sm py-2 px-2.5 text-xs text-white outline-none focus:border-blue-500 font-bold"
                >
                  <option value="active">✅ 정상 사용 (Active)</option>
                  <option value="inactive">❌ 미사용 (Inactive)</option>
                  <option value="suspended">⏸️ 이용 중지 (Suspended)</option>
                </select>
              </div>

              {/* HokmaNote */}
              <div className="space-y-1">
                <label className="text-[10px] text-gray-400 font-bold block">HokmaNote 조판기</label>
                <select
                  value={editHokmaStatus}
                  onChange={(e) => onEditHokmaStatusChange(e.target.value as ModuleStatus)}
                  className="w-full bg-black/60 border border-white/10 rounded-sm py-2 px-2.5 text-xs text-white outline-none focus:border-blue-500 font-bold"
                >
                  <option value="active">✅ 정상 사용 (Active)</option>
                  <option value="pending_setup">⏳ 설치 대기 (Pending)</option>
                  <option value="trial">🎁 체험 사용 (Trial)</option>
                  <option value="grace">⚠️ 유예 사용 (Grace)</option>
                  <option value="inactive">❌ 미사용 (Inactive)</option>
                  <option value="suspended">⏸️ 이용 중지 (Suspended)</option>
                </select>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-2 border-t border-white/5">
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-gray-400 font-bold">HokmaNote 허용 기기 수:</span>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={editHokmaMaxDevices}
                  onChange={(e) => onEditHokmaMaxDevicesChange(Math.max(1, parseInt(e.target.value) || 1))}
                  className="w-14 bg-black/60 border border-white/10 rounded-sm py-1 px-2 text-xs text-center font-bold"
                />
                <span className="text-[10px] text-gray-500">대</span>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-[10px] text-gray-400 font-bold">기기 세션 연장:</span>
                <select
                  value={hokmaLicenseEditor.autoExtendSession ? 'auto' : 'manual'}
                  onChange={(e) => hokmaLicenseEditor.onAutoExtendSessionChange?.(e.target.value === 'auto')}
                  className="bg-black/60 border border-white/10 rounded-sm py-1 px-2 text-xs text-white font-bold outline-none focus:border-blue-500"
                >
                  <option value="manual">수동 연장 (기본)</option>
                  <option value="auto">자동 연장 (+30일)</option>
                </select>
              </div>
            </div>

            <HokmaLicenseSection editor={hokmaLicenseEditor} />

            {/* AMF 영상 서버 권한 및 기기 수 제한 */}
            {amfEditor && (
              <div className="space-y-3 pt-3 border-t border-white/10">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[10px] text-gray-400 font-bold block">AMF 영상 서버</label>
                    <select
                      value={amfEditor.status}
                      onChange={(e) => amfEditor.onStatusChange(e.target.value as ModuleStatus)}
                      className="w-full bg-black/60 border border-white/10 rounded-sm py-2 px-2.5 text-xs text-white outline-none focus:border-cyan-500 font-bold"
                    >
                      <option value="inactive">❌ 미사용 (OFF)</option>
                      <option value="active">✅ 정상 사용 (Active)</option>
                      <option value="pending_setup">⏳ 설치 대기 (Pending)</option>
                      <option value="trial">🎁 체험 사용 (Trial)</option>
                      <option value="grace">⚠️ 유예 사용 (Grace)</option>
                      <option value="suspended">⏸️ 이용 중지 (Suspended)</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] text-gray-400 font-bold block">AMF 허용 기기 수 (별도 제한)</label>
                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="number"
                        min={1}
                        max={10}
                        value={amfEditor.maxDevices}
                        onChange={(e) => amfEditor.onMaxDevicesChange(Math.max(1, parseInt(e.target.value) || 1))}
                        className="w-16 bg-black/60 border border-white/10 rounded-sm py-1.5 px-2 text-xs text-center font-bold"
                      />
                      <span className="text-[10px] text-gray-500">대</span>
                    </div>
                  </div>
                </div>

                {amfEditor.status !== 'inactive' && (
                  <HokmaLicenseSection
                    editor={amfEditor.licenseEditor}
                    title="AMF 원격 라이선스 (만료일 · 유예기간)"
                  />
                )}
              </div>
            )}

            <div className="flex justify-end pt-2 border-t border-white/5">
              <button
                onClick={onSaveStatus}
                disabled={isSavingStatus}
                className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white rounded-sm text-xs font-bold transition-all flex items-center gap-1"
              >
                {isSavingStatus ? <Loader2 size={12} className="animate-spin" /> : null}
                <span>권한 및 라이선스 저장</span>
              </button>
            </div>
          </div>

          {/* 💡 섹션 2: HokmaNote 설치 코드 발급 및 관리 (HokmaActivationSection 위임) */}
          <HokmaActivationSection
            academy={academy}
            issuedCodeInfo={issuedCodeInfo}
            isIssuingCode={isIssuingCode}
            onIssueCode={onIssueCode}
            activationCodes={activationCodes}
            isLoadingCodes={isLoadingCodes}
            isRevokingCodeId={isRevokingCodeId}
            onRevokeCode={onRevokeCode}
            revealingCodeId={revealingCodeId}
            onRevealCode={onRevealCode}
            installUrl={installUrl}
            isInstallUrlConfigured={isInstallUrlConfigured}
          />

          {/* 섹션 3: 등록된 Mac 기기 현황 및 원격 제어 (RegisteredDevicesSection 위임) */}
          <RegisteredDevicesSection
            academy={academy}
            isRevokingDevice={isRevokingDevice}
            onRevokeDevice={onRevokeDevice}
            isExtendingSessionId={isExtendingSessionId}
            onExtendSession={onExtendSession}
          />
        </div>

        {/* 푸터 (고정 하단 바) */}
        <div className="flex items-center justify-end px-5 py-3 border-t border-white/10 bg-[#141414] shrink-0">
          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-white/10 hover:bg-white/15 text-white rounded text-xs font-bold transition-all"
          >
            닫기
          </button>
        </div>
      </motion.div>
    </div>
  );
};
