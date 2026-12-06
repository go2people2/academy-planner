-- ============================================================================
-- HokmaNote Ed25519 서명 기반 라이선스 제어 컬럼 추가 마이그레이션
-- 대상 테이블: academy_modules
-- 작성일: 2026-12-06
-- ============================================================================

-- 1. 라이선스 상태 / 만료일 / 오프라인 유예 일수 컬럼 추가
ALTER TABLE academy_modules
  ADD COLUMN IF NOT EXISTS license_status TEXT NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS license_expires_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS grace_period_days INTEGER NOT NULL DEFAULT 7;

-- 2. 기존 행 데이터 정합성 백필 (기존 status 기반 초기 매핑)
--   - status = 'trial' 인 경우: license_status = 'trial', 만료일이 비어 있으면 기존 trial_ends_at 또는 +30일 설정
--   - status = 'suspended' 인 경우: license_status = 'suspended'
--   - 그 외 ('active', 'pending_setup', 'grace', 'inactive'): license_status = 'active', license_expires_at = NULL (기존 유지)
UPDATE academy_modules
SET
  license_status = CASE
    WHEN status = 'trial' THEN 'trial'
    WHEN status = 'suspended' THEN 'suspended'
    ELSE 'active'
  END,
  license_expires_at = CASE
    WHEN status = 'trial' THEN COALESCE(license_expires_at, trial_ends_at, timezone('utc'::text, now()) + interval '30 days')
    ELSE license_expires_at
  END
WHERE module_code IN ('ams', 'hokmanote');

-- 3. 제약 조건 추가 (재실행 안전성 위해 기존 제약 조건 제거 후 생성)
ALTER TABLE academy_modules
  DROP CONSTRAINT IF EXISTS chk_academy_modules_license_status,
  DROP CONSTRAINT IF EXISTS chk_academy_modules_grace_period_days,
  DROP CONSTRAINT IF EXISTS chk_academy_modules_trial_requires_expires_at;

ALTER TABLE academy_modules
  ADD CONSTRAINT chk_academy_modules_license_status
    CHECK (license_status IN ('trial', 'active', 'expired', 'suspended')),
  ADD CONSTRAINT chk_academy_modules_grace_period_days
    CHECK (grace_period_days >= 0),
  ADD CONSTRAINT chk_academy_modules_trial_requires_expires_at
    CHECK (license_status <> 'trial' OR license_expires_at IS NOT NULL);

-- ============================================================================
-- [참고] 롤백 전용 SQL (필요 시 아래 쿼리 실행)
-- ============================================================================
/*
ALTER TABLE academy_modules
  DROP CONSTRAINT IF EXISTS chk_academy_modules_trial_requires_expires_at,
  DROP CONSTRAINT IF EXISTS chk_academy_modules_grace_period_days,
  DROP CONSTRAINT IF EXISTS chk_academy_modules_license_status;

ALTER TABLE academy_modules
  DROP COLUMN IF EXISTS grace_period_days,
  DROP COLUMN IF EXISTS license_expires_at,
  DROP COLUMN IF EXISTS license_status;
*/
