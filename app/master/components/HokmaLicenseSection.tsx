'use client';

import React from 'react';
import { LicenseStatus } from '@/types/modules';
import { KeyRound, Calendar, Infinity as InfinityIcon, AlertTriangle } from 'lucide-react';

export interface HokmaLicenseEditorState {
  status: LicenseStatus;
  effectiveStatus: LicenseStatus;
  expiresAt: string | null;
  gracePeriodDays: number;
  autoExtendSession?: boolean;
  onStatusChange: (status: LicenseStatus) => void;
  onExpiresAtChange: (expiresAt: string | null) => void;
  onGracePeriodDaysChange: (days: number) => void;
  onAutoExtendSessionChange?: (enabled: boolean) => void;
}

interface HokmaLicenseSectionProps {
  editor: HokmaLicenseEditorState;
  title?: string;
}

function toKstDateInputValue(isoString: string | null): string {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function kstEndOfDayToUtcIso(dateStr: string): string | null {
  if (!dateStr) return null;
  const parsed = new Date(`${dateStr}T23:59:59+09:00`);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function addKstDaysToUtcIso(days: number): string {
  const todayKst = toKstDateInputValue(new Date().toISOString());
  const base = new Date(`${todayKst}T00:00:00Z`);
  base.setUTCDate(base.getUTCDate() + days);
  const targetDateStr = base.toISOString().slice(0, 10);
  return kstEndOfDayToUtcIso(targetDateStr)!;
}

function formatKstPreview(isoString: string | null): string {
  if (!isoString) return '만료일 없음 (무기한)';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '-';
  const kst = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
  return `${kst} (KST) / ${isoString}`;
}

export const HokmaLicenseSection: React.FC<HokmaLicenseSectionProps> = ({
  editor,
  title = 'HokmaNote 원격 라이선스 (Ed25519 서명)',
}) => {
  const {
    status,
    effectiveStatus,
    expiresAt,
    gracePeriodDays,
    onStatusChange,
    onExpiresAtChange,
    onGracePeriodDaysChange,
  } = editor;

  const isAutoExpired = effectiveStatus === 'expired' && (status === 'trial' || status === 'active');
  const needsExpiryWarning = (status === 'trial' || status === 'expired') && !expiresAt;

  return (
    <div className="space-y-3 pt-3 border-t border-white/10">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-emerald-400 flex items-center gap-1.5">
          <KeyRound size={13} />
          <span>{title}</span>
        </span>
        {isAutoExpired && (
          <span className="px-2 py-0.5 rounded-[2px] bg-red-500/15 text-red-400 border border-red-500/30 text-[10px] font-bold">
            만료일 경과 → 응답 시 expired 자동 전환
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {/* 라이선스 상태 */}
        <div className="space-y-1">
          <label className="text-[10px] text-gray-400 font-bold block">라이선스 상태</label>
          <select
            value={status}
            onChange={(e) => onStatusChange(e.target.value as LicenseStatus)}
            className="w-full bg-black/60 border border-white/10 rounded-sm py-2 px-2.5 text-xs text-white outline-none focus:border-emerald-500 font-bold"
          >
            <option value="active">✅ 정식 구독 (active)</option>
            <option value="trial">🎁 체험판 (trial)</option>
            <option value="expired">⌛ 기간 만료 (expired)</option>
            <option value="suspended">⏸️ 이용 정지 (suspended)</option>
          </select>
        </div>

        {/* 오프라인 유예 일수 */}
        <div className="space-y-1">
          <label className="text-[10px] text-gray-400 font-bold block">오프라인 유예 일수</label>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={0}
              max={365}
              value={gracePeriodDays}
              onChange={(e) => onGracePeriodDaysChange(Math.max(0, Math.min(365, parseInt(e.target.value, 10) || 0)))}
              className="w-24 bg-black/60 border border-white/10 rounded-sm py-2 px-2.5 text-xs text-center font-bold text-white outline-none focus:border-emerald-500"
            />
            <span className="text-[11px] text-gray-400">일 (기본 7일)</span>
          </div>
        </div>
      </div>

      {/* 만료일 설정 및 프리셋 */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label className="text-[10px] text-gray-400 font-bold flex items-center gap-1">
            <Calendar size={11} />
            <span>만료일 (KST 23:59:59 기준 → UTC ISO 저장)</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={toKstDateInputValue(expiresAt)}
            onChange={(e) => onExpiresAtChange(kstEndOfDayToUtcIso(e.target.value))}
            className="bg-black/60 border border-white/10 rounded-sm py-1.5 px-2.5 text-xs text-white font-mono outline-none focus:border-emerald-500"
          />

          {[30, 60, 90].map((days) => (
            <button
              key={days}
              type="button"
              onClick={() => onExpiresAtChange(addKstDaysToUtcIso(days))}
              className="px-2.5 py-1.5 bg-white/5 hover:bg-emerald-500/20 border border-white/10 hover:border-emerald-500/30 text-gray-200 rounded-sm text-[11px] font-bold transition-colors"
            >
              +{days}일
            </button>
          ))}

          <button
            type="button"
            disabled={status !== 'active'}
            onClick={() => onExpiresAtChange(null)}
            title={status !== 'active' ? '무기한(null)은 정식 구독(active) 상태에서만 허용됩니다.' : '만료일 없음으로 설정'}
            className="px-2.5 py-1.5 bg-white/5 hover:bg-blue-500/20 disabled:opacity-35 disabled:cursor-not-allowed border border-white/10 hover:border-blue-500/30 text-gray-200 rounded-sm text-[11px] font-bold transition-colors flex items-center gap-1"
          >
            <InfinityIcon size={12} />
            <span>무기한</span>
          </button>
        </div>

        <div className="text-[10px] text-gray-400 font-mono bg-black/30 px-2.5 py-1.5 rounded-sm border border-white/5">
          {formatKstPreview(expiresAt)}
        </div>

        {needsExpiryWarning && (
          <div className="flex items-center gap-1.5 text-[11px] text-amber-400 font-bold">
            <AlertTriangle size={12} />
            <span>
              {status === 'trial'
                ? '체험판(trial)은 반드시 만료일을 지정해야 저장됩니다.'
                : '만료(expired) 상태는 만료일을 지정해 주세요.'}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
