export type ModuleCode = 'ams' | 'hokmanote' | 'amf';

export type LicenseStatus = 'trial' | 'active' | 'expired' | 'suspended';

export type ModuleStatus = 
  | 'inactive'      // 미사용
  | 'trial'         // 체험 사용
  | 'pending_setup' // 계약 완료 / 설치 대기
  | 'active'        // 정상 사용
  | 'grace'         // 유예 사용
  | 'suspended';    // 이용 중지

export type ActivationCodeStatus = 'issued' | 'used' | 'expired' | 'revoked';

export type DeviceStatus = 'active' | 'revoked';

export type DeviceAuthStatus =
  | 'none'              // 오답노트 미사용
  | 'unregistered'      // 기기 미등록
  | 'unconfigured'      // 세션 식별 불가 (확인 필요)
  | 'active'            // 정상 (잔여 7일 초과)
  | 'expiring_soon'     // 만료 임박 (잔여 7일 이내)
  | 'partial_expired'   // 일부 기기 만료 (다중 기기 중 일부 만료)
  | 'expired'           // 모든 기기 만료
  | 'revoked';          // 차단됨

export interface DeviceSessionInfo {
  id: string;
  expires_at: string;
  last_used_at?: string;
  is_expired: boolean;
  days_remaining: number;
}

export interface AcademyModule {
  id: string;
  academy_id: string;
  module_code: ModuleCode;
  status: ModuleStatus;
  license_status?: LicenseStatus;
  license_expires_at?: string | null;
  grace_period_days?: number;
  auto_extend_session?: boolean;
  plan_code?: string;
  max_devices: number;
  trial_ends_at?: string | null;
  grace_until?: string | null;
  notes?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ActivationCode {
  id: string;
  academy_id: string;
  module_code: ModuleCode;
  code_hash?: string;
  code_prefix: string;
  code_masked?: string;
  status: ActivationCodeStatus;
  expires_at: string;
  max_uses: number;
  used_count: number;
  used_at?: string | null;
  revoked_at?: string | null;
  created_by?: string | null;
  created_at: string;
  can_reveal?: boolean; // 서버에 복호화 가능한 암호문이 저장되어 있는지 여부
  plain_code?: string;  // 명시적 복호화 요청 시 반환된 원문 코드
}

export interface AcademyDevice {
  id: string;
  academy_id: string;
  module_code: ModuleCode;
  device_uuid: string;
  device_name: string;
  platform: 'macos' | 'windows';
  os_version?: string | null;
  app_version?: string | null;
  status: DeviceStatus;
  activated_at: string;
  last_seen_at: string;
  revoked_at?: string | null;
  metadata?: Record<string, any>;
  session?: DeviceSessionInfo | null;
  has_ambiguous_sessions?: boolean;
}

export interface AcademyAdminAccount {
  login_id: string;
  name: string;
}

export interface ModuleLicenseOverview {
  status: LicenseStatus;
  stored_status: LicenseStatus;
  expires_at: string | null;
  grace_period_days: number;
}

export interface DeviceAuthSummary {
  status: DeviceAuthStatus;
  earliest_expires_at?: string | null;
  days_remaining?: number | null;
  total_devices: number;
  active_devices: number;
  expired_devices: number;
}

export interface AcademyModuleOverview {
  id: string;
  academy_name: string;
  slug: string;
  admin_accounts?: AcademyAdminAccount[];
  is_suspended: boolean;
  ams_status: ModuleStatus;
  hokmanote_status: ModuleStatus;
  hokmanote_max_devices: number;
  hokmanote_auto_extend_session: boolean;
  hokmanote_license?: ModuleLicenseOverview;
  active_device_count: number;
  registered_devices: AcademyDevice[];
  is_legacy_installation: boolean; // 기존 .env 설치본 여부
  device_auth_summary?: DeviceAuthSummary;
  amf_status: ModuleStatus;
  amf_max_devices: number;
  amf_license?: ModuleLicenseOverview;
  amf_active_device_count: number;
  amf_registered_devices: AcademyDevice[];
  amf_device_auth_summary?: DeviceAuthSummary;
  latest_activity: {
    source: 'AMS' | 'HokmaNote' | 'none';
    timestamp?: string;
    display: string;
  };
}
