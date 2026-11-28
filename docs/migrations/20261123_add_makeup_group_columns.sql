-- ============================================================
-- 보강 그룹 식별 및 시간 범위 보존 컬럼 추가 (초안 - 미실행)
-- 대상 테이블: public.ams_session_logs
-- 작성일: 2026-11-23
-- 주의: 운영 DB에 실행하기 전 반드시 검토 후 Supabase SQL Editor에서 실행하세요.
-- ============================================================

-- 1. 보강 그룹 ID 및 보강 시간 범위(시작~종료) 컬럼 추가 (모두 NULL 허용)
--    - 기존 데이터에 대해 임의로 그룹 ID를 백필하지 않습니다.
--    - 기존 NULL 레거시 보강은 화면에서 (날짜 | 시작~종료 | 사유) 기준 폴백으로 표시됩니다.
ALTER TABLE public.ams_session_logs
  ADD COLUMN IF NOT EXISTS makeup_group_id TEXT NULL,
  ADD COLUMN IF NOT EXISTS makeup_time_range TEXT NULL;

-- 2. 그룹 ID 조회 성능용 부분 인덱스
CREATE INDEX IF NOT EXISTS idx_ams_session_logs_makeup_group_id
  ON public.ams_session_logs (academy_id, makeup_group_id)
  WHERE makeup_group_id IS NOT NULL;

-- ============================================================
-- [중요] 저장 충돌 / 동일 학생·동일 시작 '시' 복수 보강 허용을 위한 제약 검토안
-- ============================================================
-- 현재 ams_session_logs 에는 (student_id, session_date, course_name, moved_to_hour)
-- UNIQUE 제약이 걸려 있어, 동일 학생에게 같은 날 같은 시작 '시'(예: 19:00~21:00 과 19:30~21:00)에
-- 서로 다른 2개의 보강을 저장할 수 없습니다.
--
-- [영향 범위 안내]
-- 아래 10곳의 기존 정규/출결 코드가 upsert(..., { onConflict: 'student_id,session_date,course_name,moved_to_hour' })를
-- 사용하고 있으므로, 기존 UNIQUE 제약을 Partial Index로 바꾸면 기존 정규 수업 upsert 시
-- PostgreSQL 42P10 (no unique or exclusion constraint matching ON CONFLICT) 에러가 발생합니다:
--   - app/api/attendance/route.ts
--   - app/[slug]/student/page.tsx (5곳)
--   - app/[slug]/dashboard/page.tsx (2곳)
--   - app/[slug]/dashboard-light/page.tsx (2곳)
--
-- 따라서 동일 학생에게 같은 시작 '시'의 복수 보강을 허용하려면:
--   1) 위 10곳의 upsert 호출을 사전 조회 후 update/insert 분기(또는 전용 RPC)로 전환한 뒤,
--   2) 아래 주석 처리된 제약 변경 SQL을 적용해야 안전합니다.
--
-- (참고용 후속 SQL - 기존 10곳 upsert 전환 완료 후에만 실행)
-- ALTER TABLE public.ams_session_logs
--   DROP CONSTRAINT IF EXISTS <기존_UNIQUE_제약명>;
-- DROP INDEX IF EXISTS <기존_UNIQUE_인덱스명>;
--
-- CREATE UNIQUE INDEX IF NOT EXISTS uq_ams_session_logs_regular_slot
--   ON public.ams_session_logs (student_id, session_date, course_name, moved_to_hour)
--   WHERE is_pure_makeup IS NOT TRUE;
--
-- CREATE UNIQUE INDEX IF NOT EXISTS uq_ams_session_logs_makeup_group_slot
--   ON public.ams_session_logs (student_id, makeup_group_id)
--   WHERE is_pure_makeup IS TRUE AND makeup_group_id IS NOT NULL;
