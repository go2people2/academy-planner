-- ==============================================================================
-- 20261112_create_device_session_audit_logs.sql
-- HokmaNote 기기 세션 관리자 기간 연장 및 감사 로그 원자적 프로시저
--
-- 목적:
--   1. 관리자 수동 연장 감사 로그 테이블 (device_session_audit_logs) 생성
--   2. session_id와 expected_expires_at을 기준으로 낙관적 락을 검증하고,
--      연장과 감사 기록을 동일 트랜잭션 내에서 원자적으로 처리하는 RPC 정의
--
-- 적용 대상: Supabase SQL Editor (배포 승인 시 적용 - 현재 미실행)
-- ==============================================================================

BEGIN;

-- 1. 감사 로그 전용 테이블 (외래키 CASCADE 배제: 원본 데이터 삭제와 무관하게 감사 이력 영구 보존)
CREATE TABLE IF NOT EXISTS public.device_session_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID NOT NULL,
    device_id UUID NOT NULL,
    academy_id UUID NOT NULL,
    action TEXT NOT NULL,
    executed_by TEXT NOT NULL,
    reason TEXT NOT NULL,
    old_expires_at TIMESTAMPTZ NOT NULL,
    new_expires_at TIMESTAMPTZ NOT NULL,
    metadata JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_device_session_audit_logs_session 
ON public.device_session_audit_logs (session_id, created_at DESC);

-- 감사 로그 테이블 보안: RLS 활성화 및 일반/비로그인 사용자 직접 접근 완전 차단
ALTER TABLE public.device_session_audit_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.device_session_audit_logs FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.device_session_audit_logs TO service_role;

-- 2. 원자적 연장 및 감사 기록 RPC 프로시저
CREATE OR REPLACE FUNCTION public.rpc_admin_extend_device_session(
    p_session_id UUID,
    p_device_id UUID,
    p_expected_expires_at TIMESTAMPTZ,
    p_executed_by TEXT,
    p_reason TEXT DEFAULT '관리자 30일 기간 연장'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_session RECORD;
    v_device RECORD;
    v_module_status TEXT;
    v_active_session_count INTEGER;
    v_now TIMESTAMPTZ := now();
    v_new_expires_at TIMESTAMPTZ;
BEGIN
    -- 0) 필수 매개변수 유효성 검증 (NULL 또는 빈 문자열 거부)
    IF p_session_id IS NULL OR p_device_id IS NULL OR p_expected_expires_at IS NULL 
       OR p_executed_by IS NULL OR trim(p_executed_by) = '' THEN
        RETURN jsonb_build_object('success', false, 'error_code', 'INVALID_ARGUMENTS', 'message', '필수 매개변수가 누락되었거나 유효하지 않습니다.');
    END IF;

    -- 1) 대상 기기 배타적 행 잠금 및 상태 검증
    SELECT id, academy_id, status, revoked_at
    INTO v_device
    FROM public.academy_devices
    WHERE id = p_device_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error_code', 'DEVICE_NOT_FOUND', 'message', '기기를 찾을 수 없습니다.');
    END IF;

    -- 기기 상태는 반드시 'active'이어야 하며 차단된 상태가 아니어야 함
    IF v_device.status <> 'active' OR v_device.revoked_at IS NOT NULL THEN
        RETURN jsonb_build_object('success', false, 'error_code', 'DEVICE_NOT_ACTIVE', 'message', '활성(active) 상태의 기기만 연장할 수 있습니다.');
    END IF;

    -- 2) 학원 오답노트 모듈 권한 검증 (단일 트랜잭션 보장: active 또는 trial만 허용)
    SELECT status
    INTO v_module_status
    FROM public.academy_modules
    WHERE academy_id = v_device.academy_id
      AND module_code = 'hokmanote';

    IF NOT FOUND OR v_module_status IS NULL OR v_module_status NOT IN ('active', 'trial') THEN
        RETURN jsonb_build_object(
            'success', false,
            'error_code', 'MODULE_NOT_ALLOWED',
            'message', '해당 학원의 오답노트 모듈 이용 권한이 활성(active/trial) 상태가 아닙니다.'
        );
    END IF;

    -- 3) 해당 기기의 미폐기 세션 유일성 검증 (모호한 다중 세션 방어)
    SELECT count(*)
    INTO v_active_session_count
    FROM public.device_sessions
    WHERE device_id = p_device_id
      AND revoked_at IS NULL;

    IF v_active_session_count > 1 THEN
        RETURN jsonb_build_object('success', false, 'error_code', 'AMBIGUOUS_SESSIONS', 'message', '해당 기기에 미폐기 세션이 여러 개 존재하여 대상을 특정할 수 없습니다.');
    END IF;

    -- 4) 대상 세션 배타적 행 잠금 (FOR UPDATE)
    SELECT id, device_id, expires_at, revoked_at
    INTO v_session
    FROM public.device_sessions
    WHERE id = p_session_id
      AND device_id = p_device_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error_code', 'SESSION_NOT_FOUND', 'message', '세션을 찾을 수 없습니다.');
    END IF;

    IF v_session.revoked_at IS NOT NULL THEN
        RETURN jsonb_build_object('success', false, 'error_code', 'SESSION_REVOKED', 'message', '폐기된 세션은 연장할 수 없습니다.');
    END IF;

    -- 5) 낙관적 락 검증: expected_expires_at 일치 여부 확인 (IS DISTINCT FROM 적용)
    IF v_session.expires_at IS DISTINCT FROM p_expected_expires_at THEN
        RETURN jsonb_build_object(
            'success', false,
            'error_code', 'SESSION_ALREADY_EXTENDED',
            'message', '세션 만료일이 이미 변경되었습니다. 최신 정보를 다시 조회해 주세요.',
            'current_expires_at', v_session.expires_at
        );
    END IF;

    -- 6) 신규 만료일 DB 내부 원자적 계산: max(기존 만료일, 현재 시각) + 30일
    v_new_expires_at := GREATEST(v_session.expires_at, v_now) + INTERVAL '30 days';

    -- 7) 세션 만료일 연장 (last_used_at은 절대 변경하지 않음)
    UPDATE public.device_sessions
    SET expires_at = v_new_expires_at
    WHERE id = p_session_id;

    -- 8) 감사 로그 작성 (원자적 커밋, 연장 시각은 created_at 및 metadata에 기록)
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
        p_session_id,
        p_device_id,
        v_device.academy_id,
        'EXTEND_30_DAYS',
        trim(p_executed_by),
        p_reason,
        v_session.expires_at,
        v_new_expires_at,
        jsonb_build_object('executed_at', v_now)
    );

    RETURN jsonb_build_object(
        'success', true,
        'session_id', p_session_id,
        'device_id', p_device_id,
        'old_expires_at', v_session.expires_at,
        'new_expires_at', v_new_expires_at
    );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_extend_device_session(UUID, UUID, TIMESTAMPTZ, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_extend_device_session(UUID, UUID, TIMESTAMPTZ, TEXT, TEXT) TO service_role;

COMMIT;
