'use client';

import React from 'react';
import { AcademyModuleOverview } from '@/types/modules';
import { Laptop, CalendarPlus, Ban, Loader2 } from 'lucide-react';

interface RegisteredDevicesSectionProps {
  academy: AcademyModuleOverview;
  isRevokingDevice: boolean;
  onRevokeDevice: (deviceId: string) => void;
  isExtendingSessionId?: string | null;
  onExtendSession?: (deviceId: string, sessionId: string, expectedExpiresAt: string) => void;
}

export const RegisteredDevicesSection: React.FC<RegisteredDevicesSectionProps> = ({
  academy,
  isRevokingDevice,
  onRevokeDevice,
  isExtendingSessionId,
  onExtendSession,
}) => {
  const devices = academy.registered_devices || [];

  return (
    <div className="space-y-3 bg-white/[0.02] border border-white/5 p-4 rounded-sm">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-black uppercase tracking-wider text-gray-300 flex items-center gap-1.5">
          <Laptop size={14} className="text-purple-400" />
          <span>3. 등록 승인된 Mac 기기 ({devices.length}대 / 최대 {academy.hokmanote_max_devices}대)</span>
        </span>
      </div>

      {devices.length === 0 ? (
        <div className="py-4 text-center text-xs text-gray-500 bg-black/20 rounded border border-white/[0.03]">
          등록된 Mac 기기가 없습니다. 원장님이 설치 코드로 첫 인증을 완료하면 자동으로 기기가 등록됩니다.
        </div>
      ) : (
        <div className="space-y-3">
          {devices.map((device) => {
            const isActive = device.status === 'active';
            return (
              <div
                key={device.id}
                className="p-3.5 bg-black/40 border border-white/10 rounded-sm space-y-3 text-xs hover:border-white/20 transition-colors"
              >
                {/* 1. 카드 상단: 기기 이름(왼쪽), 상태 배지(오른쪽) */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Laptop size={14} className="text-gray-400 shrink-0" />
                    <span className="font-bold text-white text-xs truncate">
                      {device.device_name}
                    </span>
                  </div>
                  <div className="shrink-0">
                    {isActive ? (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-[2px] bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-[10px] font-bold whitespace-nowrap">
                        연결 정상
                      </span>
                    ) : (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-[2px] bg-red-500/10 text-red-400 border border-red-500/20 text-[10px] font-bold whitespace-nowrap">
                        차단됨
                      </span>
                    )}
                  </div>
                </div>

                {/* 2. 보조 정보 행: OS 버전, 앱 버전 (좁은 화면 자동 줄바꿈) */}
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-gray-400">
                  <span className="inline-flex items-center gap-1">
                    <span className="text-gray-500">OS:</span>
                    <span className="font-mono text-gray-300">
                      {device.platform} {device.os_version || '-'}
                    </span>
                  </span>
                  <span className="text-gray-600">•</span>
                  <span className="inline-flex items-center gap-1">
                    <span className="text-gray-500">앱 버전:</span>
                    <span className="font-mono text-gray-300">
                      {device.app_version || '알 수 없음'}
                    </span>
                  </span>
                </div>

                {/* 3. 인증 만료일 영역 (별도 행/박스로 강조) */}
                <div className="p-2.5 bg-white/[0.03] border border-white/5 rounded-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-medium text-gray-400 shrink-0">인증 만료일:</span>
                    {device.has_ambiguous_sessions ? (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-[2px] bg-amber-500/10 text-amber-400 border border-amber-500/20 text-[10px] font-bold whitespace-nowrap">
                        세션 확인 필요
                      </span>
                    ) : device.session ? (
                      <span className="font-mono text-xs text-gray-200 font-semibold">
                        {new Intl.DateTimeFormat('ko-KR', {
                          timeZone: 'Asia/Seoul',
                          year: 'numeric',
                          month: '2-digit',
                          day: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                          hour12: false,
                        }).format(new Date(device.session.expires_at))}{' '}
                        <span className="text-[10px] text-gray-400 font-normal">(KST)</span>
                      </span>
                    ) : (
                      <span className="text-gray-500 text-xs">미설정</span>
                    )}
                  </div>

                  {/* D-Day 상태 뱃지 */}
                  {device.session && !device.has_ambiguous_sessions && (
                    <div className="shrink-0 self-start sm:self-auto">
                      {device.session.is_expired ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-[2px] bg-red-500/10 text-red-400 border border-red-500/20 text-[10px] font-bold whitespace-nowrap">
                          만료됨 (D+{Math.abs(device.session.days_remaining)})
                        </span>
                      ) : device.session.days_remaining <= 7 ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-[2px] bg-amber-500/10 text-amber-400 border border-amber-500/20 text-[10px] font-bold whitespace-nowrap">
                          만료 임박 (D-{device.session.days_remaining})
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-[2px] bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-[10px] font-bold whitespace-nowrap">
                          정상 (D-{device.session.days_remaining})
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* 4. 최근 접속 정보 행 */}
                <div className="text-[11px] text-gray-400 flex items-center gap-1.5">
                  <span className="text-gray-500">최근 접속:</span>
                  <span className="text-gray-300 font-mono">
                    {device.last_seen_at
                      ? new Intl.DateTimeFormat('ko-KR', {
                          timeZone: 'Asia/Seoul',
                          year: 'numeric',
                          month: '2-digit',
                          day: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                          hour12: false,
                        }).format(new Date(device.last_seen_at)) + ' (KST)'
                      : '기록 없음'}
                  </span>
                </div>

                {/* 5. 카드 하단 작업 영역 분리: [30일 연장], [기기 해제] */}
                <div className="flex items-center justify-end gap-2 pt-2.5 border-t border-white/5">
                  {isActive && device.session && !device.has_ambiguous_sessions && onExtendSession && (
                    <button
                      onClick={() => onExtendSession(device.id, device.session!.id, device.session!.expires_at)}
                      disabled={isExtendingSessionId === device.session.id}
                      className="px-3 py-1.5 bg-blue-500/10 hover:bg-blue-500/20 text-blue-400 border border-blue-500/20 rounded-sm text-xs font-bold transition-all flex items-center gap-1.5 disabled:opacity-50"
                    >
                      {isExtendingSessionId === device.session.id ? (
                        <>
                          <Loader2 size={12} className="animate-spin" />
                          <span>연장 중...</span>
                        </>
                      ) : (
                        <>
                          <CalendarPlus size={12} />
                          <span>30일 연장</span>
                        </>
                      )}
                    </button>
                  )}

                  {isActive && (
                    <button
                      onClick={() => onRevokeDevice(device.id)}
                      disabled={isRevokingDevice}
                      className="px-3 py-1.5 bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/20 rounded-sm text-xs font-bold transition-all flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Ban size={12} />
                      <span>기기 해제</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
