-- ============================================================
-- 교재코드 단일 마이그레이션 복구 SQL (Rollback)
-- 파일명: docs/migrations/20261118_rollback_m12_mwndan2_bookcode.sql
-- ============================================================

BEGIN;

SET LOCAL lock_timeout = '5s';

DO $$
DECLARE
  v_old_code CONSTANT TEXT := 'hokma--2022-m12-mwn2-main';
  v_new_code CONSTANT TEXT := 'hokma--2022-m12-mwndan2-main';

  v_modified_students_cnt INT;
  v_modified_units_cnt INT;
  v_modified_ab_cnt INT;
  v_modified_tb_cnt INT;
  v_old_code_recreated_cnt INT;

  v_new_ref_students_cnt INT;
  v_new_ref_shares_cnt INT;
  v_new_ref_books_cnt INT;
  v_new_ref_v3_cnt INT;
  v_new_ref_digital_cnt INT;
  v_new_unit_cnt INT;

  v_target_ids UUID[];
  v_diff_cnt INT;
  v_old_tb_cnt INT;
  v_new_tb_cnt INT;
  v_old_unit_cnt INT;
BEGIN
  -- ============================================================
  -- [1단계] 배타적 테이블 잠금 획득
  -- ============================================================
  LOCK TABLE public.ams_textbooks IN EXCLUSIVE MODE;
  LOCK TABLE public.ams_textbook_units IN EXCLUSIVE MODE;
  LOCK TABLE public.ams_textbook_shares IN EXCLUSIVE MODE;
  LOCK TABLE public.ams_academy_books IN EXCLUSIVE MODE;
  LOCK TABLE public.student_book_assignments_v3 IN EXCLUSIVE MODE;
  LOCK TABLE public.ams_digital_math_modules IN EXCLUSIVE MODE;
  LOCK TABLE public.ams_students IN SHARE ROW EXCLUSIVE MODE;

  -- ============================================================
  -- [2단계] 복구 사전 충돌 검사 (변경 직후 스냅샷과 현재 DB 비교)
  -- ============================================================
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = '_backup_20261118_m12_mwndan2_students_post') THEN
    RAISE EXCEPTION '복구 중단: 변경 직후 스냅샷(public._backup_20261118_m12_mwndan2_students_post) 테이블이 없어 충돌 감지가 불가합니다.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = '_backup_20261118_m12_mwndan2_units_post') THEN
    RAISE EXCEPTION '복구 중단: 변경 직후 스냅샷(public._backup_20261118_m12_mwndan2_units_post) 테이블이 없습니다.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = '_backup_20261118_m12_mwndan2_academy_books_post') THEN
    RAISE EXCEPTION '복구 중단: 변경 직후 스냅샷(public._backup_20261118_m12_mwndan2_academy_books_post) 테이블이 없습니다.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = '_backup_20261118_m12_mwndan2_textbooks_post') THEN
    RAISE EXCEPTION '복구 중단: 변경 직후 스냅샷(public._backup_20261118_m12_mwndan2_textbooks_post) 테이블이 없습니다.';
  END IF;

  -- 1) 대상 학생 6명 중 마이그레이션 이후 추가 수정/삭제/누락 감지 (FULL OUTER JOIN)
  WITH current_target_students AS (
    SELECT * FROM public.ams_students WHERE id IN (SELECT id FROM public._backup_20261118_m12_mwndan2_students_post)
  )
  SELECT COUNT(*) INTO v_modified_students_cnt
  FROM current_target_students s
  FULL OUTER JOIN public._backup_20261118_m12_mwndan2_students_post post ON s.id = post.id
  WHERE s.id IS NULL 
     OR post.id IS NULL 
     OR to_jsonb(s) IS DISTINCT FROM to_jsonb(post);

  IF v_modified_students_cnt <> 0 THEN
    RAISE EXCEPTION '복구 중단: 마이그레이션 커밋 이후 학생 데이터가 수정되거나 삭제되었습니다. (%건) 자동 복구를 중단하고 보고합니다.', v_modified_students_cnt;
  END IF;

  -- 2) 단원 12개 추가 수정/삭제/누락 감지 (FULL OUTER JOIN)
  WITH current_target_units AS (
    SELECT * FROM public.ams_textbook_units 
    WHERE bookcode = v_new_code OR id IN (SELECT id FROM public._backup_20261118_m12_mwndan2_units_post)
  )
  SELECT COUNT(*) INTO v_modified_units_cnt
  FROM current_target_units u
  FULL OUTER JOIN public._backup_20261118_m12_mwndan2_units_post post ON u.id = post.id
  WHERE u.id IS NULL 
     OR post.id IS NULL 
     OR to_jsonb(u) IS DISTINCT FROM to_jsonb(post);

  IF v_modified_units_cnt <> 0 THEN
    RAISE EXCEPTION '복구 중단: 마이그레이션 커밋 이후 단원 데이터가 수정되거나 삭제되었습니다. (%건)', v_modified_units_cnt;
  END IF;

  -- 3) ams_academy_books 추가 수정/삭제/누락 감지
  WITH current_target_ab AS (
    SELECT * FROM public.ams_academy_books
    WHERE id IN (SELECT id FROM public._backup_20261118_m12_mwndan2_academy_books_post)
  )
  SELECT COUNT(*) INTO v_modified_ab_cnt
  FROM current_target_ab a
  FULL OUTER JOIN public._backup_20261118_m12_mwndan2_academy_books_post post ON a.id = post.id
  WHERE a.id IS NULL 
     OR post.id IS NULL 
     OR to_jsonb(a) IS DISTINCT FROM to_jsonb(post);

  IF v_modified_ab_cnt <> 0 THEN
    RAISE EXCEPTION '복구 중단: 마이그레이션 커밋 이후 ams_academy_books 데이터가 수정되거나 삭제되었습니다. (%건)', v_modified_ab_cnt;
  END IF;

  -- 4) 교재 마스터 추가 수정/삭제/누락 감지 (FULL OUTER JOIN)
  WITH current_target_tb AS (
    SELECT * FROM public.ams_textbooks WHERE bookcode = v_new_code
  )
  SELECT COUNT(*) INTO v_modified_tb_cnt
  FROM current_target_tb tb
  FULL OUTER JOIN public._backup_20261118_m12_mwndan2_textbooks_post post ON tb.bookcode = post.bookcode
  WHERE tb.bookcode IS NULL 
     OR post.bookcode IS NULL 
     OR to_jsonb(tb) IS DISTINCT FROM to_jsonb(post);

  IF v_modified_tb_cnt <> 0 THEN
    RAISE EXCEPTION '복구 중단: 마이그레이션 커밋 이후 신규 교재 마스터가 수정되거나 삭제되었습니다. (%건)', v_modified_tb_cnt;
  END IF;

  -- 5) 기존 코드가 커밋 이후 외부에서 다시 생성되었는지 감지
  SELECT COUNT(*) INTO v_old_code_recreated_cnt 
  FROM public.ams_textbooks 
  WHERE bookcode = v_old_code;

  IF v_old_code_recreated_cnt <> 0 THEN
    RAISE EXCEPTION '복구 중단: 기존 교재코드가 이미 별도로 다시 생성되어 충돌합니다. (%건)', v_old_code_recreated_cnt;
  END IF;

  -- 6) 대상 6명 외 다른 학생이나 타 테이블에 신규 코드가 참조되었는지 감지
  SELECT array_agg(id) INTO v_target_ids FROM public._backup_20261118_m12_mwndan2_students;

  SELECT COUNT(*) INTO v_new_ref_students_cnt
  FROM public.ams_students s
  WHERE s.id <> ALL(v_target_ids)
    AND (s.assigned_books @> jsonb_build_array(v_new_code) OR s.book_courses ? v_new_code);

  SELECT COUNT(*) INTO v_new_ref_shares_cnt 
  FROM public.ams_textbook_shares 
  WHERE bookcode = v_new_code;

  SELECT COUNT(*) INTO v_new_ref_books_cnt 
  FROM public.ams_academy_books 
  WHERE bookcode = v_new_code
    AND id NOT IN (SELECT id FROM public._backup_20261118_m12_mwndan2_academy_books_post);

  SELECT COUNT(*) INTO v_new_ref_v3_cnt 
  FROM public.student_book_assignments_v3 
  WHERE bookcode = v_new_code;

  SELECT COUNT(*) INTO v_new_ref_digital_cnt 
  FROM public.ams_digital_math_modules 
  WHERE bookcode = v_new_code;

  IF v_new_ref_students_cnt <> 0 OR v_new_ref_shares_cnt <> 0 OR v_new_ref_books_cnt <> 0 
     OR v_new_ref_v3_cnt <> 0 OR v_new_ref_digital_cnt <> 0 THEN
    RAISE EXCEPTION '복구 중단: 커밋 이후 신규 코드를 참조하는 새로운 데이터가 생성되었습니다. (외부학생: %, 공유: %, 설정: %, v3: %, digital: %)',
      v_new_ref_students_cnt, v_new_ref_shares_cnt, v_new_ref_books_cnt, v_new_ref_v3_cnt, v_new_ref_digital_cnt;
  END IF;

  -- ============================================================
  -- [3단계] 원본 백업 기반 1:1 원복 실행
  -- ============================================================

  -- 1) 기존 교재 마스터를 원본 백업에서 먼저 복원 삽입
  INSERT INTO public.ams_textbooks (
    bookcode, title, grade, category, publisher, e_period,
    status, share_scope, share_status, has_problem_data,
    created_by_academy_id, created_at, updated_at
  )
  SELECT 
    bookcode, title, grade, category, publisher, e_period,
    status, share_scope, share_status, has_problem_data,
    created_by_academy_id, created_at, now()
  FROM public._backup_20261118_m12_mwndan2_textbooks;

  -- 2) 단원 12개 교재코드 원복
  UPDATE public.ams_textbook_units u
  SET bookcode = b.bookcode, updated_at = now()
  FROM public._backup_20261118_m12_mwndan2_units b
  WHERE u.id = b.id;

  -- 3) ams_academy_books 교재코드 원복
  UPDATE public.ams_academy_books a
  SET bookcode = b.bookcode, updated_at = now()
  FROM public._backup_20261118_m12_mwndan2_academy_books b
  WHERE a.id = b.id;

  -- 4) 신규 마스터 삭제 전 잔여 참조 0건 재검증
  SELECT COUNT(*) INTO v_new_unit_cnt FROM public.ams_textbook_units WHERE bookcode = v_new_code;
  SELECT COUNT(*) INTO v_new_ref_shares_cnt FROM public.ams_textbook_shares WHERE bookcode = v_new_code;
  SELECT COUNT(*) INTO v_new_ref_books_cnt FROM public.ams_academy_books WHERE bookcode = v_new_code;
  SELECT COUNT(*) INTO v_new_ref_v3_cnt FROM public.student_book_assignments_v3 WHERE bookcode = v_new_code;
  SELECT COUNT(*) INTO v_new_ref_digital_cnt FROM public.ams_digital_math_modules WHERE bookcode = v_new_code;

  IF v_new_unit_cnt <> 0 OR v_new_ref_shares_cnt <> 0 OR v_new_ref_books_cnt <> 0 
     OR v_new_ref_v3_cnt <> 0 OR v_new_ref_digital_cnt <> 0 THEN
    RAISE EXCEPTION '복구 중단: 신규 코드에 잔여 외래키/배정 참조가 남아 있어 신규 마스터를 삭제할 수 없습니다.';
  END IF;

  -- 5) 신규 교재 마스터 삭제
  DELETE FROM public.ams_textbooks WHERE bookcode = v_new_code;

  -- 6) 대상 학생 6명 배정 원본 1:1 복원 (ams_students에는 updated_at 컬럼 없음)
  UPDATE public.ams_students s
  SET 
    assigned_books = b.assigned_books,
    book_courses = b.book_courses
  FROM public._backup_20261118_m12_mwndan2_students b
  WHERE s.id = b.id;

  -- ============================================================
  -- [4단계] 복구 사후 심층 검증 (Deep Assertions)
  -- ============================================================

  -- A. 학생 검증 (원본 백업 대비 전체 행 동일 비교)
  WITH current_restored_students AS (
    SELECT * FROM public.ams_students WHERE id IN (SELECT id FROM public._backup_20261118_m12_mwndan2_students)
  )
  SELECT COUNT(*) INTO v_diff_cnt
  FROM current_restored_students s
  FULL OUTER JOIN public._backup_20261118_m12_mwndan2_students b ON s.id = b.id
  WHERE s.id IS NULL 
     OR b.id IS NULL 
     OR to_jsonb(s) IS DISTINCT FROM to_jsonb(b);

  IF v_diff_cnt <> 0 THEN
    RAISE EXCEPTION '복구 사후검증 실패: 복원된 학생 전체 데이터가 사전 백업과 불일치 (%건)', v_diff_cnt;
  END IF;

  -- B. 단원 검증 (updated_at 제외 전체 행 JSON 비교 및 일치)
  WITH current_restored_units AS (
    SELECT * FROM public.ams_textbook_units 
    WHERE bookcode = v_old_code OR id IN (SELECT id FROM public._backup_20261118_m12_mwndan2_units)
  )
  SELECT COUNT(*) INTO v_diff_cnt
  FROM current_restored_units u
  FULL OUTER JOIN public._backup_20261118_m12_mwndan2_units b ON u.id = b.id
  WHERE u.id IS NULL 
     OR b.id IS NULL 
     OR u.bookcode <> b.bookcode
     OR (to_jsonb(u) - 'updated_at') IS DISTINCT FROM (to_jsonb(b) - 'updated_at');

  IF v_diff_cnt <> 0 THEN
    RAISE EXCEPTION '복구 사후검증 실패: 복원된 단원 전체 데이터가 사전 백업과 불일치 (%건)', v_diff_cnt;
  END IF;

  -- C. ams_academy_books 검증 (updated_at 제외 전체 메타데이터 비교)
  WITH current_restored_ab AS (
    SELECT * FROM public.ams_academy_books WHERE id IN (SELECT id FROM public._backup_20261118_m12_mwndan2_academy_books)
  )
  SELECT COUNT(*) INTO v_diff_cnt
  FROM current_restored_ab a
  FULL OUTER JOIN public._backup_20261118_m12_mwndan2_academy_books b ON a.id = b.id
  WHERE a.id IS NULL 
     OR b.id IS NULL 
     OR a.bookcode <> b.bookcode
     OR (to_jsonb(a) - 'updated_at') IS DISTINCT FROM (to_jsonb(b) - 'updated_at');

  IF v_diff_cnt <> 0 THEN
    RAISE EXCEPTION '복구 사후검증 실패: 복원된 ams_academy_books 데이터가 사전 백업과 불일치 (%건)', v_diff_cnt;
  END IF;

  -- D. 교재 마스터 검증 (updated_at 제외 전체 메타데이터 비교)
  WITH current_restored_tb AS (
    SELECT * FROM public.ams_textbooks WHERE bookcode = v_old_code
  )
  SELECT COUNT(*) INTO v_diff_cnt
  FROM current_restored_tb tb
  FULL OUTER JOIN public._backup_20261118_m12_mwndan2_textbooks b ON tb.bookcode = b.bookcode
  WHERE tb.bookcode IS NULL 
     OR b.bookcode IS NULL 
     OR (to_jsonb(tb) - 'updated_at') IS DISTINCT FROM (to_jsonb(b) - 'updated_at');

  IF v_diff_cnt <> 0 THEN
    RAISE EXCEPTION '복구 사후검증 실패: 복원된 교재 마스터 메타데이터가 사전 백업과 불일치 (%건)', v_diff_cnt;
  END IF;

  -- E. 잔여 집계 검증
  SELECT COUNT(*) INTO v_old_tb_cnt FROM public.ams_textbooks WHERE bookcode = v_old_code;
  SELECT COUNT(*) INTO v_new_tb_cnt FROM public.ams_textbooks WHERE bookcode = v_new_code;
  SELECT COUNT(*) INTO v_old_unit_cnt FROM public.ams_textbook_units WHERE bookcode = v_old_code;

  IF v_old_tb_cnt <> 1 THEN RAISE EXCEPTION '복구검증 실패: 기존 교재 마스터 복원 실패 (%건)', v_old_tb_cnt; END IF;
  IF v_new_tb_cnt <> 0 THEN RAISE EXCEPTION '복구검증 실패: 신규 교재 마스터 잔존 (%건)', v_new_tb_cnt; END IF;
  IF v_old_unit_cnt <> 12 THEN RAISE EXCEPTION '복구검증 실패: 단원 12개 복원 실패 (%개)', v_old_unit_cnt; END IF;

  RAISE NOTICE '✅ [복구 성공] 원본 백업 기준으로 교재 1건, 단원 12개, 학원설정 1건, 학생 6명 데이터가 안전하게 복원되었습니다.';
END $$;

COMMIT;
