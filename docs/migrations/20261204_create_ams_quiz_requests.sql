-- ============================================================
-- 숙제 퀴즈 무인 자동 생성 파일럿 (1단계)
-- 대상 테이블: public.ams_quiz_requests
-- Realtime Authorization 정책: realtime.messages (Private Broadcast 채널)
-- 작성일: 2026-12-04
-- ============================================================

-- 1. 퀴즈 생성 요청 테이블 생성
CREATE TABLE IF NOT EXISTS public.ams_quiz_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  academy_id UUID NOT NULL REFERENCES public.ams_academies(id) ON DELETE CASCADE,
  student_id UUID NULL REFERENCES public.ams_students(id) ON DELETE SET NULL,
  student_name TEXT NULL,
  requested_by_teacher_id UUID NULL REFERENCES public.ams_teachers(id) ON DELETE SET NULL,
  bookcode TEXT NOT NULL,
  book_name TEXT NULL,
  start_page INT NOT NULL CHECK (start_page >= 1),
  end_page INT NOT NULL CHECK (end_page >= start_page),
  problem_count INT NOT NULL DEFAULT 8 CHECK (problem_count BETWEEN 1 AND 30),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'completed', 'failed', 'expired')),
  error_message TEXT NULL,
  claimed_by_device_id UUID NULL REFERENCES public.academy_devices(id) ON DELETE SET NULL,
  claimed_at TIMESTAMPTZ NULL,
  completed_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. 조회 및 타임아웃 정리용 인덱스
CREATE INDEX IF NOT EXISTS idx_ams_quiz_requests_academy_status_created
  ON public.ams_quiz_requests (academy_id, status, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_ams_quiz_requests_processing_claimed
  ON public.ams_quiz_requests (academy_id, claimed_at)
  WHERE status = 'processing';

-- 3. RLS 활성화 (anon 직접 접근 전면 차단, 서버 service_role만 접근)
ALTER TABLE public.ams_quiz_requests ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.ams_quiz_requests FROM anon, authenticated;

-- 4. Private Broadcast 채널 Realtime Authorization 정책
--    단기 JWT(role='authenticated', academy_id='<UUID>')를 가진 기기만
--    자기 학원 채널('quiz-requests:<academy_id>')을 구독(SELECT)할 수 있음.
--    클라이언트 임의 발송(INSERT)은 정책을 열지 않아 차단되며, 오직 서버(service_role)만 발송 가능.
DROP POLICY IF EXISTS "allow_academy_device_read_quiz_broadcast" ON realtime.messages;

CREATE POLICY "allow_academy_device_read_quiz_broadcast"
  ON realtime.messages
  FOR SELECT
  TO authenticated
  USING (
    realtime.topic() = ('quiz-requests:' || COALESCE(auth.jwt() ->> 'academy_id', ''))
  );

-- 5. (선택) pg_cron 등에서 주기 실행할 수 있는 타임아웃 정리 함수
--    - processing 5분 초과 -> pending 복구
--    - pending 2시간 초과 -> expired 처리
CREATE OR REPLACE FUNCTION public.reconcile_stale_quiz_requests(p_academy_id UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_requeued INT := 0;
  v_expired INT := 0;
BEGIN
  UPDATE public.ams_quiz_requests
  SET status = 'pending',
      claimed_at = NULL,
      claimed_by_device_id = NULL
  WHERE status = 'processing'
    AND claimed_at < (now() - INTERVAL '5 minutes')
    AND (p_academy_id IS NULL OR academy_id = p_academy_id);
  GET DIAGNOSTICS v_requeued = ROW_COUNT;

  UPDATE public.ams_quiz_requests
  SET status = 'expired'
  WHERE status = 'pending'
    AND created_at < (now() - INTERVAL '2 hours')
    AND (p_academy_id IS NULL OR academy_id = p_academy_id);
  GET DIAGNOSTICS v_expired = ROW_COUNT;

  RETURN jsonb_build_object('requeued', v_requeued, 'expired', v_expired);
END;
$$;

REVOKE ALL ON FUNCTION public.reconcile_stale_quiz_requests(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_stale_quiz_requests(UUID) TO service_role;
