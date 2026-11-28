-- ============================================================
-- 11권 일괄 교재코드 마이그레이션 복구 SQL (Rollback)
-- 대상: 공수2 교재 11권 일괄 원복
-- 파일명: docs/migrations/20261118_rollback_11books_gt2_to_gs2.sql
-- ============================================================

BEGIN;

SET LOCAL lock_timeout = '5s';

DO $$
DECLARE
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
  -- [2단계] 매핑 임시 테이블 생성
  -- ============================================================
  CREATE TEMP TABLE temp_gt2_gs2_map (
    old_code TEXT PRIMARY KEY,
    new_code TEXT UNIQUE,
    expected_units INT NOT NULL,
    expected_assigned INT NOT NULL,
    expected_courses INT NOT NULL
  ) ON COMMIT DROP;

  INSERT INTO temp_gt2_gs2_map (old_code, new_code, expected_units, expected_assigned, expected_courses) VALUES
    ('common--2022-gt2-gnssen-main', 'common--2022-gs2-gnssen-main', 13, 16, 16),
    ('common--2022-gt2-rpm-main',    'common--2022-gs2-rpm-main',    10, 18, 18),
    ('common--2022-gt2-ssen-main',   'common--2022-gs2-ssen-main',   10, 0,  0),
    ('common--2022-gt2-ilpum-main',  'common--2022-gs2-ilpum-main',  12, 0,  0),
    ('common--2022-gt2-bla-main',    'common--2022-gs2-bla-main',    0,  0,  0),
    ('common--2022-gt2-sseny-main',  'common--2022-gs2-sseny-main',  0,  0,  0),
    ('common--2022-gt2-pungb-main',  'common--2022-gs2-pungb-main',  9,  2,  2),
    ('hokma--2022-gt2-mwg1-main',    'hokma--2022-gs2-mwg1-main',    13, 3,  3),
    ('hokma--2022-gt2-mwn1-main',    'hokma--2022-gs2-mwn1-main',    6,  5,  5),
    ('hokma--2022-gt2-mwg2-main',    'hokma--2022-gs2-mwg2-main',    14, 2,  0),
    ('hokma--2022-gt2-mwn2-main',    'hokma--2022-gs2-mwn2-main',    0,  0,  0);

  -- ============================================================
  -- [3단계] 복구 사전 충돌 검사 (변경 직후 스냅샷과 현재 DB 비교)
  -- ============================================================
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = '_backup_20261118_11books_gt2_students_post') THEN
    RAISE EXCEPTION '복구 중단: 변경 직후 스냅샷(public._backup_20261118_11books_gt2_students_post) 테이블이 없어 충돌 감지가 불가합니다.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = '_backup_20261118_11books_gt2_units_post') THEN
    RAISE EXCEPTION '복구 중단: 변경 직후 스냅샷(public._backup_20261118_11books_gt2_units_post) 테이블이 없습니다.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = '_backup_20261118_11books_gt2_academy_books_post') THEN
    RAISE EXCEPTION '복구 중단: 변경 직후 스냅샷(public._backup_20261118_11books_gt2_academy_books_post) 테이블이 없습니다.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = '_backup_20261118_11books_gt2_textbooks_post') THEN
    RAISE EXCEPTION '복구 중단: 변경 직후 스냅샷(public._backup_20261118_11books_gt2_textbooks_post) 테이블이 없습니다.';
  END IF;

  -- 1) 대상 학생 19명 중 마이그레이션 이후 추가 수정/삭제/누락 감지 (FULL OUTER JOIN)
  WITH current_target_students AS (
    SELECT * FROM public.ams_students WHERE id IN (SELECT id FROM public._backup_20261118_11books_gt2_students_post)
  )
  SELECT COUNT(*) INTO v_modified_students_cnt
  FROM current_target_students s
  FULL OUTER JOIN public._backup_20261118_11books_gt2_students_post post ON s.id = post.id
  WHERE s.id IS NULL 
     OR post.id IS NULL 
     OR to_jsonb(s) IS DISTINCT FROM to_jsonb(post);

  IF v_modified_students_cnt <> 0 THEN
    RAISE EXCEPTION '복구 중단: 마이그레이션 커밋 이후 학생 데이터가 수정되거나 삭제되었습니다. (%건) 자동 복구를 중단하고 보고합니다.', v_modified_students_cnt;
  END IF;

  -- 2) 단원 87개 추가 수정/삭제/누락 감지 (FULL OUTER JOIN)
  WITH current_target_units AS (
    SELECT * FROM public.ams_textbook_units 
    WHERE bookcode IN (SELECT new_code FROM temp_gt2_gs2_map)
       OR id IN (SELECT id FROM public._backup_20261118_11books_gt2_units_post)
  )
  SELECT COUNT(*) INTO v_modified_units_cnt
  FROM current_target_units u
  FULL OUTER JOIN public._backup_20261118_11books_gt2_units_post post ON u.id = post.id
  WHERE u.id IS NULL 
     OR post.id IS NULL 
     OR to_jsonb(u) IS DISTINCT FROM to_jsonb(post);

  IF v_modified_units_cnt <> 0 THEN
    RAISE EXCEPTION '복구 중단: 마이그레이션 커밋 이후 단원 데이터가 수정되거나 삭제되었습니다. (%건)', v_modified_units_cnt;
  END IF;

  -- 3) ams_academy_books 추가 수정/삭제/누락 감지
  WITH current_target_ab AS (
    SELECT * FROM public.ams_academy_books
    WHERE id IN (SELECT id FROM public._backup_20261118_11books_gt2_academy_books_post)
  )
  SELECT COUNT(*) INTO v_modified_ab_cnt
  FROM current_target_ab a
  FULL OUTER JOIN public._backup_20261118_11books_gt2_academy_books_post post ON a.id = post.id
  WHERE a.id IS NULL 
     OR post.id IS NULL 
     OR to_jsonb(a) IS DISTINCT FROM to_jsonb(post);

  IF v_modified_ab_cnt <> 0 THEN
    RAISE EXCEPTION '복구 중단: 마이그레이션 커밋 이후 ams_academy_books 데이터가 수정되거나 삭제되었습니다. (%건)', v_modified_ab_cnt;
  END IF;

  -- 4) 교재 마스터 11권 추가 수정/삭제/누락 감지 (FULL OUTER JOIN)
  WITH current_target_tb AS (
    SELECT * FROM public.ams_textbooks WHERE bookcode IN (SELECT new_code FROM temp_gt2_gs2_map)
  )
  SELECT COUNT(*) INTO v_modified_tb_cnt
  FROM current_target_tb tb
  FULL OUTER JOIN public._backup_20261118_11books_gt2_textbooks_post post ON tb.bookcode = post.bookcode
  WHERE tb.bookcode IS NULL 
     OR post.bookcode IS NULL 
     OR to_jsonb(tb) IS DISTINCT FROM to_jsonb(post);

  IF v_modified_tb_cnt <> 0 THEN
    RAISE EXCEPTION '복구 중단: 마이그레이션 커밋 이후 신규 교재 마스터가 수정되거나 삭제되었습니다. (%건)', v_modified_tb_cnt;
  END IF;

  -- 5) 기존 코드 11개가 커밋 이후 외부에서 다시 생성되었는지 감지
  SELECT COUNT(*) INTO v_old_code_recreated_cnt 
  FROM public.ams_textbooks 
  WHERE bookcode IN (SELECT old_code FROM temp_gt2_gs2_map);

  IF v_old_code_recreated_cnt <> 0 THEN
    RAISE EXCEPTION '복구 중단: 기존 교재코드가 이미 별도로 다시 생성되어 충돌합니다. (%건)', v_old_code_recreated_cnt;
  END IF;

  -- 6) 대상 19명 외 다른 학생이나 타 테이블에 신규 코드가 참조되었는지 감지
  SELECT array_agg(id) INTO v_target_ids FROM public._backup_20261118_11books_gt2_students;

  SELECT COUNT(*) INTO v_new_ref_students_cnt
  FROM public.ams_students s
  WHERE s.id <> ALL(v_target_ids)
    AND EXISTS (
      SELECT 1 FROM temp_gt2_gs2_map m
      WHERE s.assigned_books @> jsonb_build_array(m.new_code)
         OR s.book_courses ? m.new_code
    );

  SELECT COUNT(*) INTO v_new_ref_shares_cnt 
  FROM public.ams_textbook_shares 
  WHERE bookcode IN (SELECT new_code FROM temp_gt2_gs2_map);

  SELECT COUNT(*) INTO v_new_ref_books_cnt 
  FROM public.ams_academy_books 
  WHERE bookcode IN (SELECT new_code FROM temp_gt2_gs2_map)
    AND id NOT IN (SELECT id FROM public._backup_20261118_11books_gt2_academy_books_post);

  -- [핵심 제약] student_book_assignments_v3 신규 코드 참조 검사
  -- 주의: student_book_assignments_v3에 이미 존재하는 신규 코드 배정(예: hokma--2022-gs2-mwg2-main)은
  -- 마이그레이션 이전부터 존재하던 실제 사용자 데이터입니다.
  -- 이 기록을 임의 삭제하거나 변경하지 않고 보존하면서 신규 마스터 교재를 삭제하는 것은 고아 데이터 발생 및 외래키 충돌을 유발하므로 양립할 수 없습니다.
  -- 따라서 예외 처리를 하지 않고, 해당 기록이 존재하는 동안 자동 복구를 중단합니다.
  SELECT COUNT(*) INTO v_new_ref_v3_cnt 
  FROM public.student_book_assignments_v3 
  WHERE bookcode IN (SELECT new_code FROM temp_gt2_gs2_map);

  IF v_new_ref_v3_cnt <> 0 THEN
    RAISE EXCEPTION '복구 중단: student_book_assignments_v3에 신규 코드를 참조하는 기존 사용자 배정 레코드가 %건 존재합니다. 기존 배정 기록 보존과 신규 마스터 삭제가 양립할 수 없으므로 자동 복구를 중단합니다. (기존 신규 코드 배정 1건 때문에 완전 원복은 별도 판단 필요)',
      v_new_ref_v3_cnt;
  END IF;

  SELECT COUNT(*) INTO v_new_ref_digital_cnt 
  FROM public.ams_digital_math_modules 
  WHERE bookcode IN (SELECT new_code FROM temp_gt2_gs2_map);

  IF v_new_ref_students_cnt <> 0 OR v_new_ref_shares_cnt <> 0 OR v_new_ref_books_cnt <> 0 OR v_new_ref_digital_cnt <> 0 THEN
    RAISE EXCEPTION '복구 중단: 커밋 이후 신규 코드를 참조하는 새로운 데이터가 생성되었습니다. (외부학생: %, 공유: %, 설정: %, digital: %)',
      v_new_ref_students_cnt, v_new_ref_shares_cnt, v_new_ref_books_cnt, v_new_ref_digital_cnt;
  END IF;

  -- ============================================================
  -- [4단계] 원본 백업 기반 1:1 원복 실행
  -- ============================================================

  -- 1) 기존 교재 마스터 11권을 원본 백업에서 먼저 복원 삽입
  INSERT INTO public.ams_textbooks (
    bookcode, title, grade, category, publisher, e_period,
    status, share_scope, share_status, has_problem_data,
    created_by_academy_id, created_at, updated_at
  )
  SELECT 
    bookcode, title, grade, category, publisher, e_period,
    status, share_scope, share_status, has_problem_data,
    created_by_academy_id, created_at, now()
  FROM public._backup_20261118_11books_gt2_textbooks;

  -- 2) 단원 87개 교재코드 원복
  UPDATE public.ams_textbook_units u
  SET bookcode = b.bookcode, updated_at = now()
  FROM public._backup_20261118_11books_gt2_units b
  WHERE u.id = b.id;

  -- 3) ams_academy_books 교재코드 원복
  UPDATE public.ams_academy_books a
  SET bookcode = b.bookcode, updated_at = now()
  FROM public._backup_20261118_11books_gt2_academy_books b
  WHERE a.id = b.id;

  -- 4) 신규 마스터 11권 삭제 전 잔여 참조 0건 재검증
  SELECT COUNT(*) INTO v_new_unit_cnt FROM public.ams_textbook_units WHERE bookcode IN (SELECT new_code FROM temp_gt2_gs2_map);
  SELECT COUNT(*) INTO v_new_ref_shares_cnt FROM public.ams_textbook_shares WHERE bookcode IN (SELECT new_code FROM temp_gt2_gs2_map);
  SELECT COUNT(*) INTO v_new_ref_books_cnt FROM public.ams_academy_books WHERE bookcode IN (SELECT new_code FROM temp_gt2_gs2_map);
  SELECT COUNT(*) INTO v_new_ref_v3_cnt FROM public.student_book_assignments_v3 WHERE bookcode IN (SELECT new_code FROM temp_gt2_gs2_map);
  SELECT COUNT(*) INTO v_new_ref_digital_cnt FROM public.ams_digital_math_modules WHERE bookcode IN (SELECT new_code FROM temp_gt2_gs2_map);

  IF v_new_unit_cnt <> 0 OR v_new_ref_shares_cnt <> 0 OR v_new_ref_books_cnt <> 0 
     OR v_new_ref_v3_cnt <> 0 OR v_new_ref_digital_cnt <> 0 THEN
    RAISE EXCEPTION '복구 중단: 신규 코드에 잔여 외래키/배정 참조가 남아 있어 신규 마스터를 삭제할 수 없습니다.';
  END IF;

  -- 5) 신규 교재 마스터 11권 삭제
  DELETE FROM public.ams_textbooks WHERE bookcode IN (SELECT new_code FROM temp_gt2_gs2_map);

  -- 6) 대상 학생 19명 배정/진도 원본 1:1 복원 (ams_students에는 updated_at 컬럼 없음)
  UPDATE public.ams_students s
  SET 
    assigned_books = b.assigned_books,
    book_courses = b.book_courses
  FROM public._backup_20261118_11books_gt2_students b
  WHERE s.id = b.id;

  -- ============================================================
  -- [5단계] 복구 사후 심층 검증 (Deep Assertions)
  -- ============================================================

  -- A. 학생 검증 (원본 백업 대비 전체 행 동일 비교)
  WITH current_restored_students AS (
    SELECT * FROM public.ams_students WHERE id IN (SELECT id FROM public._backup_20261118_11books_gt2_students)
  )
  SELECT COUNT(*) INTO v_diff_cnt
  FROM current_restored_students s
  FULL OUTER JOIN public._backup_20261118_11books_gt2_students b ON s.id = b.id
  WHERE s.id IS NULL 
     OR b.id IS NULL 
     OR to_jsonb(s) IS DISTINCT FROM to_jsonb(b);

  IF v_diff_cnt <> 0 THEN
    RAISE EXCEPTION '복구 사후검증 실패: 복원된 학생 전체 데이터가 사전 백업과 불일치 (%건)', v_diff_cnt;
  END IF;

  -- B. 단원 검증 (updated_at 제외 전체 행 JSON 비교 및 일치)
  WITH current_restored_units AS (
    SELECT * FROM public.ams_textbook_units 
    WHERE bookcode IN (SELECT old_code FROM temp_gt2_gs2_map)
       OR id IN (SELECT id FROM public._backup_20261118_11books_gt2_units)
  )
  SELECT COUNT(*) INTO v_diff_cnt
  FROM current_restored_units u
  FULL OUTER JOIN public._backup_20261118_11books_gt2_units b ON u.id = b.id
  WHERE u.id IS NULL 
     OR b.id IS NULL 
     OR u.bookcode <> b.bookcode
     OR (to_jsonb(u) - 'updated_at') IS DISTINCT FROM (to_jsonb(b) - 'updated_at');

  IF v_diff_cnt <> 0 THEN
    RAISE EXCEPTION '복구 사후검증 실패: 복원된 단원 전체 데이터가 사전 백업과 불일치 (%건)', v_diff_cnt;
  END IF;

  -- C. ams_academy_books 검증 (updated_at 제외 전체 메타데이터 비교)
  WITH current_restored_ab AS (
    SELECT * FROM public.ams_academy_books WHERE id IN (SELECT id FROM public._backup_20261118_11books_gt2_academy_books)
  )
  SELECT COUNT(*) INTO v_diff_cnt
  FROM current_restored_ab a
  FULL OUTER JOIN public._backup_20261118_11books_gt2_academy_books b ON a.id = b.id
  WHERE a.id IS NULL
     OR b.id IS NULL
     OR a.bookcode <> b.bookcode
     OR (to_jsonb(a) - 'updated_at') IS DISTINCT FROM (to_jsonb(b) - 'updated_at');

  IF v_diff_cnt <> 0 THEN
    RAISE EXCEPTION '복구 사후검증 실패: 복원된 ams_academy_books 데이터가 사전 백업과 불일치 (%건)', v_diff_cnt;
  END IF;

  -- D. 교재 마스터 검증 (updated_at 제외 전체 메타데이터 비교)
  WITH current_restored_tb AS (
    SELECT * FROM public.ams_textbooks WHERE bookcode IN (SELECT old_code FROM temp_gt2_gs2_map)
  )
  SELECT COUNT(*) INTO v_diff_cnt
  FROM current_restored_tb tb
  FULL OUTER JOIN public._backup_20261118_11books_gt2_textbooks b ON tb.bookcode = b.bookcode
  WHERE tb.bookcode IS NULL 
     OR b.bookcode IS NULL 
     OR (to_jsonb(tb) - 'updated_at') IS DISTINCT FROM (to_jsonb(b) - 'updated_at');

  IF v_diff_cnt <> 0 THEN
    RAISE EXCEPTION '복구 사후검증 실패: 복원된 교재 마스터 메타데이터가 사전 백업과 불일치 (%건)', v_diff_cnt;
  END IF;

  -- E. 잔여 집계 검증
  SELECT COUNT(*) INTO v_old_tb_cnt FROM public.ams_textbooks WHERE bookcode IN (SELECT old_code FROM temp_gt2_gs2_map);
  SELECT COUNT(*) INTO v_new_tb_cnt FROM public.ams_textbooks WHERE bookcode IN (SELECT new_code FROM temp_gt2_gs2_map);
  SELECT COUNT(*) INTO v_old_unit_cnt FROM public.ams_textbook_units WHERE bookcode IN (SELECT old_code FROM temp_gt2_gs2_map);

  IF v_old_tb_cnt <> 11 THEN RAISE EXCEPTION '복구검증 실패: 기존 교재 마스터 11권 복원 실패 (%건)', v_old_tb_cnt; END IF;
  IF v_new_tb_cnt <> 0 THEN RAISE EXCEPTION '복구검증 실패: 신규 교재 마스터 잔존 (%건)', v_new_tb_cnt; END IF;
  IF v_old_unit_cnt <> 87 THEN RAISE EXCEPTION '복구검증 실패: 단원 87개 복원 실패 (%개)', v_old_unit_cnt; END IF;

  RAISE NOTICE '✅ [복구 성공] 원본 백업 기준으로 교재 11권, 단원 87개, 학생 19명 데이터가 안전하게 복원되었습니다.';
END $$;

COMMIT;
