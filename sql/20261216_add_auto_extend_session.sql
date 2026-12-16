-- ============================================================================
-- HokmaNote 기기 세션 자동 연장 / 수동 연장 선택 컬럼 추가 마이그레이션
-- 대상 테이블: academy_modules
-- 작성일: 2026-12-16
--
-- [실행 순서]
--   1. Supabase SQL Editor에서 본 파일의 STEP 1을 먼저 실행합니다.
--   2. (선택) STEP 2 조회 쿼리로 기존 행에 기본값(false = 수동 연장)이 정상 반영되었는지 확인합니다.
--   3. DB 반영 완료 후 애플리케이션(AMS 서버) 코드를 배포합니다.
--      (마스터 UI에서 정상 납부 학원만 '자동 연장'으로 전환하여 사용)
--
-- [RLS 보안 정책 참고]
--   academy_modules 테이블에는 기존 마이그레이션(20260914)에서
--   "Deny direct client access to academy_modules" (FOR ALL TO public USING (false) WITH CHECK (false))
--   테이블 단위 RLS 정책이 적용되어 있습니다.
--   따라서 새로 추가되는 auto_extend_session 컬럼 역시 일반 클라이언트 직접 접근이 차단되며,
--   서버 API(service_role)를 통해서만 조회/수정됩니다.
-- ============================================================================

-- [STEP 1] auto_extend_session 컬럼 추가 (기본값: false = 수동 연장)
ALTER TABLE academy_modules
  ADD COLUMN IF NOT EXISTS auto_extend_session BOOLEAN NOT NULL DEFAULT false;

-- [STEP 2] 적용 결과 확인용 조회 쿼리 (필요 시 실행)
-- SELECT academy_id, module_code, status, license_status, auto_extend_session
-- FROM academy_modules
-- WHERE module_code = 'hokmanote';

-- ============================================================================
-- [참고] 롤백 전용 SQL (문제 발생 시 아래 쿼리 실행)
-- ============================================================================
/*
ALTER TABLE academy_modules
  DROP COLUMN IF EXISTS auto_extend_session;
*/
