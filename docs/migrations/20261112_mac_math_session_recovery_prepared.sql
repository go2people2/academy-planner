-- ==============================================================================
-- 20261112_mac_math_session_recovery_prepared.sql
-- [준비용/미실행] mac-math 만료 세션 대상 한정 원자적 복구 및 감사 기록 스크립트
--
-- 🚨 주의: 본 스크립트는 운영 DB에 아직 실행되지 않은 "준비" 파일입니다.
--         실행 승인 및 오답노트 로컬 device_uuid 대조 확인 후 Supabase SQL Editor에서 실행합니다.
--
-- 대상 한정:
--   - 학원: Mac 수학 (f6a96c7d-59b9-4c20-af26-fdfa47ef52ae)
--   - 기기 ID: 9a2fa156-a9c2-4cc9-84f6-1fa2bbf0a1fd
--   - 세션 ID: e3691b08-8caf-45e6-b4d9-3d536b8de49a
-- ==============================================================================

BEGIN;

-- 1. 감사 로그 전용 테이블 생성 (revoke_reason 컬럼 오용 방지)
CREATE TABLE IF NOT EXISTS public.device_session_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID NOT NULL REFERENCES public.device_sessions(id) ON DELETE CASCADE,
    device_id UUID NOT NULL REFERENCES public.academy_devices(id) ON DELETE CASCADE,
    academy_id UUID NOT NULL REFERENCES public.ams_academies(id) ON DELETE CASCADE,
    action TEXT NOT NULL,
    executed_by TEXT NOT NULL,
    reason TEXT NOT NULL,
    old_expires_at TIMESTAMPTZ NOT NULL,
    new_expires_at TIMESTAMPTZ NOT NULL,
    metadata JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 2. 원자적 복구 실행 프로시저 (엄격한 대상 및 사전 조건 검증)
DO $$
DECLARE
    -- 엄격히 지정된 대상 식별자
    c_target_academy_id CONSTANT UUID := 'f6a96c7d-59b9-4c20-af26-fdfa47ef52ae';
    c_target_device_id CONSTANT UUID := '9a2fa156-a9c2-4cc9-84f6-1fa2bbf0a1fd';
    c_target_session_id CONSTANT UUID := 'e3691b08-8caf-45e6-b4d9-3d536b8de49a';
    
    -- 실행자 및 사유 명시
    c_executed_by CONSTANT TEXT := 'admin_manual_recovery';
    c_reason CONSTANT TEXT := 'HokmaNote 30일 절대만료 도래 세션 슬라이딩 연장 전환 및 기기 복구';

    v_device RECORD;
    v_session RECORD;
    v_module RECORD;
    v_now TIMESTAMPTZ := timezone('utc'::text, now());
    v_new_expires_at TIMESTAMPTZ := v_now + INTERVAL '30 days';
BEGIN
    -- 1) 기기 상태 및 학원 소속 검증
    SELECT id, academy_id, device_uuid, status, revoked_at
    INTO v_device
    FROM public.academy_devices
    WHERE id = c_target_device_id
      AND academy_id = c_target_academy_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '[복구 거부] 대상 기기를 찾을 수 없거나 학원 소속이 일치하지 않습니다.';
    END IF;

    IF v_device.status = 'revoked' OR v_device.revoked_at IS NOT NULL THEN
        RAISE EXCEPTION '[복구 거부] 기기가 차단(revoked) 상태이므로 복구할 수 없습니다.';
    END IF;

    -- 2) 모듈 이용 권한 검증
    SELECT id, status
    INTO v_module
    FROM public.academy_modules
    WHERE academy_id = c_target_academy_id
      AND module_code = 'hokmanote';

    IF v_module.status IN ('inactive', 'suspended') THEN
        RAISE EXCEPTION '[복구 거부] 학원의 오답노트 모듈 이용 권한이 비활성 또는 정지 상태입니다.';
    END IF;

    -- 3) 세션 상태 검증 (만료되었으나 폐기되지 않은 상태)
    SELECT id, device_id, expires_at, revoked_at
    INTO v_session
    FROM public.device_sessions
    WHERE id = c_target_session_id
      AND device_id = c_target_device_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION '[복구 거부] 대상 세션이 존재하지 않거나 기기와 일치하지 않습니다.';
    END IF;

    IF v_session.revoked_at IS NOT NULL THEN
        RAISE EXCEPTION '[복구 거부] 세션이 이미 폐기(revoked)되었으므로 복구할 수 없습니다.';
    END IF;

    IF v_session.expires_at > v_now THEN
        RAISE NOTICE '[안내] 세션이 아직 만료되지 않았습니다. 만료일 연장만 진행합니다.';
    END IF;

    -- 4) 원자적 세션 연장 수행 (기존 토큰 해시 및 기기 식별자 100% 보존)
    UPDATE public.device_sessions
    SET expires_at = v_new_expires_at,
        last_used_at = v_now
    WHERE id = c_target_session_id;

    -- 5) 감사 기록 작성 (동일 트랜잭션 내 원자적 커밋)
    INSERT INTO public.device_session_audit_logs (
        session_id,
        device_id,
        academy_id,
        action,
        executed_by,
        reason,
        old_expires_at,
        new_expires_at,
        metadata
    ) VALUES (
        c_target_session_id,
        c_target_device_id,
        c_target_academy_id,
        'MANUAL_SESSION_EXTEND',
        c_executed_by,
        c_reason,
        v_session.expires_at,
        v_new_expires_at,
        jsonb_build_object(
            'device_uuid_verified', true,
            'original_created_at', v_now
        )
    );

    RAISE NOTICE '[복구 성공] mac-math 세션 만료일이 % 로 안전하게 연장되었습니다.', v_new_expires_at;
END $$;

COMMIT;
