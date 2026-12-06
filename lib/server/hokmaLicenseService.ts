import type crypto from 'crypto';
import type { LicenseStatus } from '@/types/modules';
import { signHokmaLicenseToken } from './hokmaLicenseCrypto';

export interface AcademyModuleLicenseRow {
  status?: string | null;
  license_status?: string | null;
  license_expires_at?: string | null;
  grace_period_days?: number | null;
}

export interface ResolvedLicenseState {
  status: LicenseStatus;
  storedStatus: LicenseStatus;
  expires_at: string | null;
  grace_period_days: number;
}

export interface SignedLicenseResponse {
  status: LicenseStatus;
  expires_at: string | null;
  grace_period_days: number;
  signed_token: string;
}

const VALID_LICENSE_STATUSES: LicenseStatus[] = ['trial', 'active', 'expired', 'suspended'];

/**
 * Date 또는 ISO 문자열을 초 단위 UTC ISO 8601 포맷(예: "2026-06-30T14:59:59Z")으로 변환합니다.
 */
export function formatUtcIsoSeconds(dateInput: string | Date): string {
  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (Number.isNaN(date.getTime())) {
    throw new Error('유효하지 않은 날짜 형식입니다.');
  }
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/**
 * DB 행으로부터 현재 시각 기준 유효 라이선스 상태(자동 만료 포함)를 계산합니다.
 * - expires_at이 현재 UTC 시각을 지났고 storedStatus가 'trial' 또는 'active'면 'expired'로 계산
 * - module.status가 'suspended' 또는 'inactive'면 'suspended'로 강제 반영
 */
export function resolveEffectiveLicenseState(
  modRow: AcademyModuleLicenseRow | null | undefined,
  nowMs: number = Date.now()
): ResolvedLicenseState {
  const gracePeriodDays =
    typeof modRow?.grace_period_days === 'number' && Number.isFinite(modRow.grace_period_days) && modRow.grace_period_days >= 0
      ? Math.floor(modRow.grace_period_days)
      : 7;

  const expiresAt = modRow?.license_expires_at ? formatUtcIsoSeconds(modRow.license_expires_at) : null;

  let storedStatus: LicenseStatus = 'active';
  if (modRow?.status === 'suspended' || modRow?.status === 'inactive') {
    storedStatus = 'suspended';
  } else if (modRow?.license_status && VALID_LICENSE_STATUSES.includes(modRow.license_status as LicenseStatus)) {
    storedStatus = modRow.license_status as LicenseStatus;
  } else if (modRow?.status === 'trial') {
    storedStatus = 'trial';
  }

  let effectiveStatus: LicenseStatus = storedStatus;
  if ((storedStatus === 'trial' || storedStatus === 'active') && expiresAt !== null) {
    if (new Date(expiresAt).getTime() <= nowMs) {
      effectiveStatus = 'expired';
    }
  }

  return {
    status: effectiveStatus,
    storedStatus,
    expires_at: expiresAt,
    grace_period_days: gracePeriodDays,
  };
}

/**
 * 학원/기기 단위의 서명된 라이선스 응답 객체(signed_token 포함)를 생성합니다.
 * 향후 '최초 활성화 시점 기준 체험일 자동 산정' 추가 시 이 계층에서 확장할 수 있습니다.
 */
export function buildSignedLicenseResponse(params: {
  academyId: string;
  deviceId: string;
  modRow: AcademyModuleLicenseRow | null | undefined;
  nowMs?: number;
  privateKeyOverride?: crypto.KeyObject | string;
}): SignedLicenseResponse {
  const nowMs = params.nowMs ?? Date.now();
  const resolved = resolveEffectiveLicenseState(params.modRow, nowMs);
  const signedToken = signHokmaLicenseToken(
    {
      academy_id: params.academyId,
      device_id: params.deviceId,
      status: resolved.status,
      expires_at: resolved.expires_at,
      grace_period_days: resolved.grace_period_days,
      iat: Math.floor(nowMs / 1000),
    },
    params.privateKeyOverride
  );

  return {
    status: resolved.status,
    expires_at: resolved.expires_at,
    grace_period_days: resolved.grace_period_days,
    signed_token: signedToken,
  };
}

/**
 * 관리자 라이선스 저장 요청의 비즈니스 규칙을 검증합니다.
 * - trial 상태에서는 expires_at = null(무기한)을 허용하지 않습니다.
 * - active 상태에서만 expires_at = null(무기한)을 허용합니다.
 */
export function validateLicenseUpdateInput(input: {
  license_status: unknown;
  license_expires_at: unknown;
  grace_period_days: unknown;
}):
  | {
      ok: true;
      data: {
        license_status: LicenseStatus;
        license_expires_at: string | null;
        grace_period_days: number;
      };
    }
  | { ok: false; error: string } {
  if (typeof input.license_status !== 'string' || !VALID_LICENSE_STATUSES.includes(input.license_status as LicenseStatus)) {
    return { ok: false, error: '유효하지 않은 라이선스 상태(license_status)입니다.' };
  }
  const licenseStatus = input.license_status as LicenseStatus;

  const graceRaw = input.grace_period_days === undefined || input.grace_period_days === null ? 7 : Number(input.grace_period_days);
  if (!Number.isInteger(graceRaw) || graceRaw < 0 || graceRaw > 365) {
    return { ok: false, error: '오프라인 유예 일수(grace_period_days)는 0~365 사이의 정수여야 합니다.' };
  }

  let normalizedExpiresAt: string | null = null;
  if (input.license_expires_at !== null && input.license_expires_at !== undefined && input.license_expires_at !== '') {
    if (typeof input.license_expires_at !== 'string') {
      return { ok: false, error: '만료일(expires_at) 형식이 올바르지 않습니다.' };
    }
    const parsed = new Date(input.license_expires_at);
    if (Number.isNaN(parsed.getTime())) {
      return { ok: false, error: '유효하지 않은 만료일(expires_at) 날짜입니다.' };
    }
    normalizedExpiresAt = formatUtcIsoSeconds(parsed);
  }

  if (licenseStatus === 'trial' && normalizedExpiresAt === null) {
    return {
      ok: false,
      error: '체험판(trial) 상태에서는 만료일(expires_at)을 반드시 설정해야 합니다. (무기한 불가)',
    };
  }

  if (licenseStatus !== 'active' && licenseStatus !== 'suspended' && normalizedExpiresAt === null) {
    return {
      ok: false,
      error: '만료일(expires_at) null(무기한)은 정식(active) 상태에서만 허용됩니다.',
    };
  }

  return {
    ok: true,
    data: {
      license_status: licenseStatus,
      license_expires_at: normalizedExpiresAt,
      grace_period_days: graceRaw,
    },
  };
}
