-- ==============================================================================
-- 20261112_sliding_device_session_refresh.sql
-- HokmaNote 기기 세션 슬라이딩 갱신(Sliding Refresh) 원자적 프로시저
--
-- 목적:
--   유효한 기기 세션의 갱신 요청 시, DB 레벨의 원자적 행 잠금(FOR UPDATE)과
--   GREATEST 함수를 사용하여 만료 시각(expires_at)을 안전하게 연장하고,
--   동시성 경합에 의한 만료일 역행 및 만료/폐기 세션의 부활을 원천 차단함.
--
-- 적용 대상: Supabase SQL Editor (배포 승인 시 적용)
-- ==============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.rpc_sliding_refresh_device_session(
    p_session_id UUID,
    p_device_id UUID,
    p_extension_days INT DEFAULT 30
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_session RECORD;
    v_now TIMESTAMPTZ := timezone('utc'::text, now());
    v_new_expires_at TIMESTAMPTZ;
BEGIN
    -- 1) 대상 세션 배타적 행 잠금 (FOR UPDATE)
    SELECT id, device_id, expires_at, revoked_at
    INTO v_session
    FROM public.device_sessions
    WHERE id = p_session_id
      AND device_id = p_device_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'success', false,
            'error_code', 'SESSION_NOT_FOUND',
            'message', '유효하지 않거나 존재하지 않는 세션입니다.'
        );
    END IF;

    -- 2) 폐기된 세션 검증
    IF v_session.revoked_at IS NOT NULL THEN
        RETURN jsonb_build_object(
            'success', false,
            'error_code', 'SESSION_REVOKED',
            'message', '폐기된 세션입니다.'
        );
    END IF;

    -- 3) 만료된 세션 검증 (경계값 <= now 처리)
    IF v_session.expires_at <= v_now THEN
        RETURN jsonb_build_object(
            'success', false,
            'error_code', 'SESSION_EXPIRED',
            'message', '세션이 만료되었습니다. 새 설치 코드로 재인증해 주세요.'
        );
    END IF;

    -- 4) 원자적 GREATEST 계산: 기존 만료일과 신규 만료일(now + extension_days) 중 더 늦은 값 유지
    v_new_expires_at := GREATEST(v_session.expires_at, v_now + (p_extension_days || ' days')::INTERVAL);

    -- 5) 세션 갱신
    UPDATE public.device_sessions
    SET last_used_at = v_now,
        expires_at = v_new_expires_at
    WHERE id = p_session_id;

    RETURN jsonb_build_object(
        'success', true,
        'session_id', p_session_id,
        'expires_at', v_new_expires_at,
        'last_used_at', v_now
    );
END;
$$;

-- 보안 권한 설정
REVOKE ALL ON FUNCTION public.rpc_sliding_refresh_device_session(UUID, UUID, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_sliding_refresh_device_session(UUID, UUID, INT) TO service_role;

COMMENT ON FUNCTION public.rpc_sliding_refresh_device_session(UUID, UUID, INT) IS 
'HokmaNote 기기 세션 슬라이딩 갱신: 미폐기·미만료 검증 및 GREATEST 기반 만료일 역행 방지 원자적 프로시저';

COMMIT;
