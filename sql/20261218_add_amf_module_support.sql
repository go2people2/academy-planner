-- ============================================================================
-- AMF 모듈 분리 지원 마이그레이션 (1단계)
-- 대상 테이블: academy_modules, activation_codes, academy_devices
-- 대상 함수: rpc_activate_device_with_code
-- 작성일: 2026-12-18
--
-- [실행 순서]
--   1. Supabase SQL Editor에서 STEP 1 (CHECK 제약조건 확장)을 실행합니다.
--   2. STEP 2 (rpc_activate_device_with_code 함수 갱신 및 service_role 권한 설정)를 실행합니다.
--   3. STEP 3 확인 쿼리로 제약조건이 정상 반영되었는지 확인합니다.
--   4. DB 반영 완료 후 애플리케이션 코드를 배포합니다.
--
-- [RLS 보안 정책 참고]
--   academy_modules, activation_codes, academy_devices, device_sessions 테이블에는
--   기존 마이그레이션(20260914)에서 FOR ALL TO public USING (false) WITH CHECK (false)
--   테이블 단위 RLS 정책이 적용되어 있습니다.
--   'amf' 행이 추가되더라도 일반 클라이언트 직접 접근은 동일하게 전면 차단되며,
--   마스터 인증(verifyMasterAuth)을 통과한 서버 API(service_role)를 통해서만 제어됩니다.
-- ============================================================================


-- ============================================================================
-- [백업] 수정 전 기존 rpc_activate_device_with_code 함수 정의 (2026-09-14 원본)
-- ============================================================================
/*
CREATE OR REPLACE FUNCTION rpc_activate_device_with_code(
    p_code_hash TEXT,
    p_device_uuid TEXT,
    p_device_name TEXT,
    p_platform TEXT,
    p_os_version TEXT,
    p_app_version TEXT,
    p_refresh_token_hash TEXT,
    p_session_expires_at TIMESTAMPTZ,
    p_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS TABLE (
    success BOOLEAN,
    error_code TEXT,
    academy_id UUID,
    academy_name TEXT,
    slug TEXT,
    device_id UUID
) 
LANGUAGE plpgsql 
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_code RECORD;
    v_mod RECORD;
    v_active_devices_count INTEGER;
    v_device_id UUID;
    v_academy RECORD;
BEGIN
    -- 1. 코드 조회 및 행 잠금
    SELECT * INTO v_code FROM activation_codes 
    WHERE code_hash = p_code_hash FOR UPDATE;

    IF NOT FOUND THEN
        RETURN QUERY SELECT false, 'INVALID_CODE', NULL::UUID, NULL::TEXT, NULL::TEXT, NULL::UUID;
        RETURN;
    END IF;

    IF v_code.status = 'revoked' THEN
        RETURN QUERY SELECT false, 'CODE_REVOKED', NULL::UUID, NULL::TEXT, NULL::TEXT, NULL::UUID;
        RETURN;
    END IF;

    IF v_code.status = 'used' OR v_code.used_count >= v_code.max_uses THEN
        RETURN QUERY SELECT false, 'CODE_ALREADY_USED', NULL::UUID, NULL::TEXT, NULL::TEXT, NULL::UUID;
        RETURN;
    END IF;

    IF v_code.expires_at < timezone('utc'::text, now()) THEN
        UPDATE activation_codes SET status = 'expired' WHERE id = v_code.id;
        RETURN QUERY SELECT false, 'CODE_EXPIRED', NULL::UUID, NULL::TEXT, NULL::TEXT, NULL::UUID;
        RETURN;
    END IF;

    -- 2. 학원 및 모듈 권한 검증
    SELECT * INTO v_mod FROM academy_modules 
    WHERE academy_id = v_code.academy_id AND module_code = v_code.module_code FOR UPDATE;

    IF NOT FOUND OR v_mod.status IN ('inactive', 'suspended') THEN
        RETURN QUERY SELECT false, 'MODULE_NOT_AVAILABLE', NULL::UUID, NULL::TEXT, NULL::TEXT, NULL::UUID;
        RETURN;
    END IF;

    -- 3. 허용 기기 수 대조 (동일 기기 재인증 제외)
    SELECT count(*) INTO v_active_devices_count FROM academy_devices 
    WHERE academy_id = v_code.academy_id AND module_code = v_code.module_code AND status = 'active'
      AND device_uuid <> p_device_uuid;

    IF v_active_devices_count >= v_mod.max_devices THEN
        RETURN QUERY SELECT false, 'DEVICE_LIMIT_EXCEEDED', NULL::UUID, NULL::TEXT, NULL::TEXT, NULL::UUID;
        RETURN;
    END IF;

    -- 4. 기기 등록 또는 재활성화 (UPSERT)
    INSERT INTO academy_devices (
        academy_id, module_code, device_uuid, device_name, platform, 
        os_version, app_version, status, activated_at, last_seen_at, metadata
    ) VALUES (
        v_code.academy_id, v_code.module_code, p_device_uuid, p_device_name, p_platform,
        p_os_version, p_app_version, 'active', timezone('utc'::text, now()), timezone('utc'::text, now()), p_metadata
    )
    ON CONFLICT (academy_id, module_code, device_uuid) DO UPDATE SET
        device_name = EXCLUDED.device_name,
        os_version = EXCLUDED.os_version,
        app_version = EXCLUDED.app_version,
        status = 'active',
        revoked_at = NULL,
        last_seen_at = timezone('utc'::text, now()),
        metadata = EXCLUDED.metadata
    RETURNING id INTO v_device_id;

    -- 5. 기존 세션 폐기 후 새 세션 등록
    UPDATE device_sessions SET revoked_at = timezone('utc'::text, now()), revoke_reason = 'new_login'
    WHERE device_id = v_device_id AND revoked_at IS NULL;

    INSERT INTO device_sessions (device_id, refresh_token_hash, expires_at)
    VALUES (v_device_id, p_refresh_token_hash, p_session_expires_at);

    -- 6. 코드 사용 완료 처리
    UPDATE activation_codes 
    SET status = 'used', used_count = used_count + 1, used_at = timezone('utc'::text, now())
    WHERE id = v_code.id;

    -- 7. 모듈 상태 전환 (pending_setup -> active)
    IF v_mod.status = 'pending_setup' THEN
        UPDATE academy_modules SET status = 'active' WHERE id = v_mod.id;
    END IF;

    -- 8. 학원 정보 조회 및 성공 반환
    SELECT academy_name, slug INTO v_academy FROM ams_academies WHERE id = v_code.academy_id;

    RETURN QUERY SELECT true, NULL::TEXT, v_code.academy_id, v_academy.academy_name, v_academy.slug, v_device_id;
END;
$$;
*/


-- ============================================================================
-- [STEP 1] academy_modules, activation_codes, academy_devices 의 module_code CHECK 확장
-- ============================================================================
DO $$
DECLARE
    r RECORD;
BEGIN
    FOR r IN
        SELECT conrelid::regclass::text AS table_name, conname
        FROM pg_constraint
        WHERE contype = 'c'
          AND conrelid IN (
              'public.academy_modules'::regclass,
              'public.activation_codes'::regclass,
              'public.academy_devices'::regclass
          )
          AND pg_get_constraintdef(oid) LIKE '%module_code%'
    LOOP
        EXECUTE format('ALTER TABLE %s DROP CONSTRAINT IF EXISTS %I', r.table_name, r.conname);
    END LOOP;
END $$;

ALTER TABLE public.academy_modules
  ADD CONSTRAINT chk_academy_modules_module_code
  CHECK (module_code IN ('ams', 'hokmanote', 'amf'));

ALTER TABLE public.activation_codes
  ADD CONSTRAINT chk_activation_codes_module_code
  CHECK (module_code IN ('hokmanote', 'amf'));

ALTER TABLE public.academy_devices
  ADD CONSTRAINT chk_academy_devices_module_code
  CHECK (module_code IN ('hokmanote', 'amf'));


-- ============================================================================
-- [STEP 2] rpc_activate_device_with_code 갱신
--   - hokmanote 경로: 기존 동작 100% 동일 유지
--   - amf 경로: license_status ('suspended', 'expired') 및 license_expires_at 만료 추가 검증
--   - 기기 수 제한: academy_id + module_code 별로 별도 카운트
-- ============================================================================
CREATE OR REPLACE FUNCTION public.rpc_activate_device_with_code(
    p_code_hash TEXT,
    p_device_uuid TEXT,
    p_device_name TEXT,
    p_platform TEXT,
    p_os_version TEXT,
    p_app_version TEXT,
    p_refresh_token_hash TEXT,
    p_session_expires_at TIMESTAMPTZ,
    p_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS TABLE (
    success BOOLEAN,
    error_code TEXT,
    academy_id UUID,
    academy_name TEXT,
    slug TEXT,
    device_id UUID
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_code RECORD;
    v_mod RECORD;
    v_active_devices_count INTEGER;
    v_device_id UUID;
    v_academy RECORD;
BEGIN
    -- 1. 코드 조회 및 행 잠금
    SELECT * INTO v_code FROM public.activation_codes
    WHERE code_hash = p_code_hash FOR UPDATE;

    IF NOT FOUND THEN
        RETURN QUERY SELECT false, 'INVALID_CODE', NULL::UUID, NULL::TEXT, NULL::TEXT, NULL::UUID;
        RETURN;
    END IF;

    IF v_code.status = 'revoked' THEN
        RETURN QUERY SELECT false, 'CODE_REVOKED', NULL::UUID, NULL::TEXT, NULL::TEXT, NULL::UUID;
        RETURN;
    END IF;

    IF v_code.status = 'used' OR v_code.used_count >= v_code.max_uses THEN
        RETURN QUERY SELECT false, 'CODE_ALREADY_USED', NULL::UUID, NULL::TEXT, NULL::TEXT, NULL::UUID;
        RETURN;
    END IF;

    IF v_code.expires_at < timezone('utc'::text, now()) THEN
        UPDATE public.activation_codes SET status = 'expired' WHERE id = v_code.id;
        RETURN QUERY SELECT false, 'CODE_EXPIRED', NULL::UUID, NULL::TEXT, NULL::TEXT, NULL::UUID;
        RETURN;
    END IF;

    -- 2. 학원 및 모듈 권한 검증 (코드의 module_code 기준)
    SELECT * INTO v_mod FROM public.academy_modules
    WHERE academy_id = v_code.academy_id AND module_code = v_code.module_code FOR UPDATE;

    IF NOT FOUND OR v_mod.status IN ('inactive', 'suspended') THEN
        RETURN QUERY SELECT false, 'MODULE_NOT_AVAILABLE', NULL::UUID, NULL::TEXT, NULL::TEXT, NULL::UUID;
        RETURN;
    END IF;

    -- AMF 전용 추가 라이선스 검증 (hokmanote 기존 동작은 그대로 유지)
    IF v_code.module_code = 'amf' THEN
        IF v_mod.license_status IN ('suspended', 'expired')
           OR (v_mod.license_expires_at IS NOT NULL AND v_mod.license_expires_at <= timezone('utc'::text, now())) THEN
            RETURN QUERY SELECT false, 'MODULE_NOT_AVAILABLE', NULL::UUID, NULL::TEXT, NULL::TEXT, NULL::UUID;
            RETURN;
        END IF;
    END IF;

    -- 3. 허용 기기 수 대조 (module_code별 별도 카운트, 동일 기기 재인증 제외)
    SELECT count(*) INTO v_active_devices_count FROM public.academy_devices
    WHERE academy_id = v_code.academy_id
      AND module_code = v_code.module_code
      AND status = 'active'
      AND device_uuid <> p_device_uuid;

    IF v_active_devices_count >= v_mod.max_devices THEN
        RETURN QUERY SELECT false, 'DEVICE_LIMIT_EXCEEDED', NULL::UUID, NULL::TEXT, NULL::TEXT, NULL::UUID;
        RETURN;
    END IF;

    -- 4. 기기 등록 또는 재활성화 (UPSERT)
    INSERT INTO public.academy_devices (
        academy_id, module_code, device_uuid, device_name, platform,
        os_version, app_version, status, activated_at, last_seen_at, metadata
    ) VALUES (
        v_code.academy_id, v_code.module_code, p_device_uuid, p_device_name, p_platform,
        p_os_version, p_app_version, 'active', timezone('utc'::text, now()), timezone('utc'::text, now()), p_metadata
    )
    ON CONFLICT (academy_id, module_code, device_uuid) DO UPDATE SET
        device_name = EXCLUDED.device_name,
        os_version = EXCLUDED.os_version,
        app_version = EXCLUDED.app_version,
        status = 'active',
        revoked_at = NULL,
        last_seen_at = timezone('utc'::text, now()),
        metadata = EXCLUDED.metadata
    RETURNING id INTO v_device_id;

    -- 5. 기존 세션 폐기 후 새 세션 등록
    UPDATE public.device_sessions SET revoked_at = timezone('utc'::text, now()), revoke_reason = 'new_login'
    WHERE device_id = v_device_id AND revoked_at IS NULL;

    INSERT INTO public.device_sessions (device_id, refresh_token_hash, expires_at)
    VALUES (v_device_id, p_refresh_token_hash, p_session_expires_at);

    -- 6. 코드 사용 완료 처리
    UPDATE public.activation_codes
    SET status = 'used', used_count = used_count + 1, used_at = timezone('utc'::text, now())
    WHERE id = v_code.id;

    -- 7. 모듈 상태 전환 (pending_setup -> active)
    IF v_mod.status = 'pending_setup' THEN
        UPDATE public.academy_modules SET status = 'active' WHERE id = v_mod.id;
    END IF;

    -- 8. 학원 정보 조회 및 성공 반환
    SELECT academy_name, slug INTO v_academy FROM public.ams_academies WHERE id = v_code.academy_id;

    RETURN QUERY SELECT true, NULL::TEXT, v_code.academy_id, v_academy.academy_name, v_academy.slug, v_device_id;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_activate_device_with_code(
    TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, JSONB
) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.rpc_activate_device_with_code(
    TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, JSONB
) TO service_role;


-- ============================================================================
-- [STEP 3] 적용 결과 확인용 조회 쿼리 (필요 시 실행)
-- ============================================================================
-- SELECT conrelid::regclass AS table_name, conname, pg_get_constraintdef(oid)
-- FROM pg_constraint
-- WHERE conrelid IN ('public.academy_modules'::regclass, 'public.activation_codes'::regclass, 'public.academy_devices'::regclass)
--   AND pg_get_constraintdef(oid) LIKE '%module_code%';


-- ============================================================================
-- [참고] 롤백 전용 SQL (문제 발생 시 아래 쿼리 실행; 'amf' 행이 없어야 제약조건 복구 가능)
-- ============================================================================
/*
-- 1) CHECK 제약조건 원상 복구
ALTER TABLE public.academy_modules DROP CONSTRAINT IF EXISTS chk_academy_modules_module_code;
ALTER TABLE public.academy_modules ADD CONSTRAINT chk_academy_modules_module_code CHECK (module_code IN ('ams', 'hokmanote'));

ALTER TABLE public.activation_codes DROP CONSTRAINT IF EXISTS chk_activation_codes_module_code;
ALTER TABLE public.activation_codes ADD CONSTRAINT chk_activation_codes_module_code CHECK (module_code = 'hokmanote');

ALTER TABLE public.academy_devices DROP CONSTRAINT IF EXISTS chk_academy_devices_module_code;
ALTER TABLE public.academy_devices ADD CONSTRAINT chk_academy_devices_module_code CHECK (module_code = 'hokmanote');

-- 2) 상단 [백업] 블록의 기존 rpc_activate_device_with_code CREATE OR REPLACE 구문과 REVOKE/GRANT 구문 재실행
*/
