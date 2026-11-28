-- ============================================================
-- 교재코드 마이그레이션: common--2022-gt1-rpm-main -> common--2022-gs1-rpm-main
-- 파일명: docs/migrations/20261118_rename_rpm_bookcode.sql
-- ============================================================

BEGIN;

-- ============================================================
-- [1단계] 잠금 대기 시간 설정 및 배타적 잠금 획득
-- lock_timeout은 전체 트랜잭션 수행 시간이 아닌,
-- 각 잠금 획득 시도의 대기 제한(최대 5초)입니다.
-- ============================================================
SET LOCAL lock_timeout = '5s';

-- 마이그레이션과 복구에서 완전히 동일한 순서로 잠금 획득
LOCK TABLE public.ams_textbooks IN EXCLUSIVE MODE;
LOCK TABLE public.ams_textbook_units IN EXCLUSIVE MODE;
LOCK TABLE public.ams_textbook_shares IN EXCLUSIVE MODE;
LOCK TABLE public.ams_academy_books IN EXCLUSIVE MODE;
LOCK TABLE public.student_book_assignments_v3 IN EXCLUSIVE MODE;
LOCK TABLE public.ams_digital_math_modules IN EXCLUSIVE MODE;
LOCK TABLE public.ams_students IN SHARE ROW EXCLUSIVE MODE;

DO $$
DECLARE
  v_old_code CONSTANT TEXT := 'common--2022-gt1-rpm-main';
  v_new_code CONSTANT TEXT := 'common--2022-gs1-rpm-main';
  
  v_old_tb_cnt INT;
  v_new_tb_cnt INT;
  v_old_unit_cnt INT;
  v_new_unit_cnt INT;
  v_ref_shares_cnt INT;
  v_ref_academy_books_cnt INT;
  v_ref_v3_assigns_cnt INT;
  v_ref_digital_mods_cnt INT;
  
  v_student_old_assigned_cnt INT;
  v_student_old_courses_cnt INT;
  v_student_new_assigned_cnt INT;
  v_student_new_courses_cnt INT;
  v_student_conflict_cnt INT;
  v_student_invalid_json_cnt INT;
  
  v_target_ids UUID[];
  v_updated_ids UUID[];
  v_backup_cnt INT;
  v_updated_cnt INT;
  v_diff_cnt INT;
BEGIN
  -- ============================================================
  -- [2단계] 실행 직전 사전 조건 및 충돌 검사 (잠금 보호 하에 수행)
  -- ============================================================
  -- 1) 교재 마스터 및 단원 건수
  SELECT COUNT(*) INTO v_old_tb_cnt FROM public.ams_textbooks WHERE bookcode = v_old_code;
  SELECT COUNT(*) INTO v_new_tb_cnt FROM public.ams_textbooks WHERE bookcode = v_new_code;
  SELECT COUNT(*) INTO v_old_unit_cnt FROM public.ams_textbook_units WHERE bookcode = v_old_code;
  SELECT COUNT(*) INTO v_new_unit_cnt FROM public.ams_textbook_units WHERE bookcode = v_new_code;

  IF v_old_tb_cnt <> 1 THEN RAISE EXCEPTION '사전검증 실패: 기존 교재 마스터가 1건이 아님 (%건)', v_old_tb_cnt; END IF;
  IF v_new_tb_cnt <> 0 THEN RAISE EXCEPTION '사전검증 실패: 신규 교재코드가 이미 존재함 (%건)', v_new_tb_cnt; END IF;
  IF v_old_unit_cnt <> 12 THEN RAISE EXCEPTION '사전검증 실패: 기존 교재 단원 수가 12개가 아님 (%개)', v_old_unit_cnt; END IF;
  IF v_new_unit_cnt <> 0 THEN RAISE EXCEPTION '사전검증 실패: 신규 교재코드 단원이 이미 존재함 (%개)', v_new_unit_cnt; END IF;

  -- 2) 타 참조 테이블 잔여 검사 (0건이어야 함)
  SELECT COUNT(*) INTO v_ref_shares_cnt FROM public.ams_textbook_shares WHERE bookcode IN (v_old_code, v_new_code);
  SELECT COUNT(*) INTO v_ref_academy_books_cnt FROM public.ams_academy_books WHERE bookcode IN (v_old_code, v_new_code);
  SELECT COUNT(*) INTO v_ref_v3_assigns_cnt FROM public.student_book_assignments_v3 WHERE bookcode IN (v_old_code, v_new_code);
  SELECT COUNT(*) INTO v_ref_digital_mods_cnt FROM public.ams_digital_math_modules WHERE bookcode IN (v_old_code, v_new_code);

  IF v_ref_shares_cnt <> 0 OR v_ref_academy_books_cnt <> 0 OR v_ref_v3_assigns_cnt <> 0 OR v_ref_digital_mods_cnt <> 0 THEN
    RAISE EXCEPTION '사전검증 실패: 타 참조 테이블에 레코드 존재 (shares: %, academy_books: %, v3: %, digital: %)', 
      v_ref_shares_cnt, v_ref_academy_books_cnt, v_ref_v3_assigns_cnt, v_ref_digital_mods_cnt;
  END IF;

  -- 3) 학생 배정/진도 집계 및 신규 코드 충돌 검사
  SELECT COUNT(*) INTO v_student_old_assigned_cnt FROM public.ams_students WHERE assigned_books @> jsonb_build_array(v_old_code);
  SELECT COUNT(*) INTO v_student_old_courses_cnt FROM public.ams_students WHERE book_courses ? v_old_code;
  SELECT COUNT(*) INTO v_student_new_assigned_cnt FROM public.ams_students WHERE assigned_books @> jsonb_build_array(v_new_code);
  SELECT COUNT(*) INTO v_student_new_courses_cnt FROM public.ams_students WHERE book_courses ? v_new_code;

  SELECT COUNT(*) INTO v_student_conflict_cnt
  FROM public.ams_students
  WHERE (assigned_books @> jsonb_build_array(v_old_code) AND assigned_books @> jsonb_build_array(v_new_code))
     OR (book_courses ? v_old_code AND book_courses ? v_new_code);

  IF v_student_old_assigned_cnt <> 19 THEN RAISE EXCEPTION '사전검증 실패: 기존 배정 학생 19명 불일치 (%명)', v_student_old_assigned_cnt; END IF;
  IF v_student_old_courses_cnt <> 16 THEN RAISE EXCEPTION '사전검증 실패: 기존 코스 학생 16명 불일치 (%명)', v_student_old_courses_cnt; END IF;
  IF v_student_new_assigned_cnt <> 0 OR v_student_new_courses_cnt <> 0 THEN RAISE EXCEPTION '사전검증 실패: 신규 코드가 이미 학생 데이터에 존재함'; END IF;
  IF v_student_conflict_cnt <> 0 THEN RAISE EXCEPTION '사전검증 실패: 기존/신규 동시 보유 학생 충돌 발견 (%명)', v_student_conflict_cnt; END IF;

  -- 4) 대상 학생의 JSON 구조 정상성 검사
  SELECT COUNT(*) INTO v_student_invalid_json_cnt
  FROM public.ams_students
  WHERE (assigned_books @> jsonb_build_array(v_old_code) OR book_courses ? v_old_code)
    AND (assigned_books IS NULL 
      OR jsonb_typeof(assigned_books) <> 'array' 
      OR (book_courses IS NOT NULL AND jsonb_typeof(book_courses) <> 'object'));

  IF v_student_invalid_json_cnt <> 0 THEN
    RAISE EXCEPTION '사전검증 실패: 대상 학생 중 assigned_books/book_courses JSON 구조 이상 발견 (%명)', v_student_invalid_json_cnt;
  END IF;

  -- 5) 대상 학생 19명 ID 집합 추출
  SELECT array_agg(id ORDER BY id) INTO v_target_ids
  FROM public.ams_students
  WHERE assigned_books @> jsonb_build_array(v_old_code) OR book_courses ? v_old_code;

  IF cardinality(v_target_ids) <> 19 THEN
    RAISE EXCEPTION '사전검증 실패: 대상 학생 합집합이 19명이 아님 (%명)', cardinality(v_target_ids);
  END IF;

  -- ============================================================
  -- [3단계] 지속 가능한 영구 백업 테이블 생성 (중복 재사용 금지)
  -- ============================================================
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = '_backup_20261118_rpm_textbooks') THEN
    RAISE EXCEPTION '백업 중단: public._backup_20261118_rpm_textbooks 테이블이 이미 존재합니다. 확인 후 정리해 주세요.';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = '_backup_20261118_rpm_units') THEN
    RAISE EXCEPTION '백업 중단: public._backup_20261118_rpm_units 테이블이 이미 존재합니다. 확인 후 정리해 주세요.';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = '_backup_20261118_rpm_students') THEN
    RAISE EXCEPTION '백업 중단: public._backup_20261118_rpm_students 테이블이 이미 존재합니다. 확인 후 정리해 주세요.';
  END IF;

  CREATE TABLE public._backup_20261118_rpm_textbooks AS 
  SELECT * FROM public.ams_textbooks WHERE bookcode = v_old_code;

  CREATE TABLE public._backup_20261118_rpm_units AS 
  SELECT * FROM public.ams_textbook_units WHERE bookcode = v_old_code;

  CREATE TABLE public._backup_20261118_rpm_students AS 
  SELECT * FROM public.ams_students WHERE id = ANY(v_target_ids);

  REVOKE ALL ON public._backup_20261118_rpm_textbooks FROM PUBLIC;
  REVOKE ALL ON public._backup_20261118_rpm_units FROM PUBLIC;
  REVOKE ALL ON public._backup_20261118_rpm_students FROM PUBLIC;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON public._backup_20261118_rpm_textbooks, public._backup_20261118_rpm_units, public._backup_20261118_rpm_students FROM anon;';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON public._backup_20261118_rpm_textbooks, public._backup_20261118_rpm_units, public._backup_20261118_rpm_students FROM authenticated;';
  END IF;

  SELECT COUNT(*) INTO v_backup_cnt FROM public._backup_20261118_rpm_students;
  IF v_backup_cnt <> 19 THEN RAISE EXCEPTION '백업 검증 실패: 백업 학생 수가 19명이 아님'; END IF;

  -- ============================================================
  -- [4단계] DML 실행
  -- ============================================================
  -- 1) 신규 교재 마스터 복제 삽입 (13개 열 전수 매핑)
  INSERT INTO public.ams_textbooks (
    bookcode, title, grade, category, publisher, e_period,
    status, share_scope, share_status, has_problem_data,
    created_by_academy_id, created_at, updated_at
  )
  SELECT 
    v_new_code, title, grade, category, publisher, e_period,
    status, share_scope, share_status, has_problem_data,
    created_by_academy_id, created_at, now()
  FROM public._backup_20261118_rpm_textbooks;

  -- 2) 단원 12개 교재코드 이전
  UPDATE public.ams_textbook_units
  SET bookcode = v_new_code, updated_at = now()
  WHERE bookcode = v_old_code;

  -- 3) 학생 assigned_books(순서 보존) 및 book_courses(값 보존) 치환 (teacher_id 제외)
  WITH updated_rows AS (
    UPDATE public.ams_students
    SET 
      assigned_books = CASE 
        WHEN assigned_books IS NOT NULL 
         AND jsonb_typeof(assigned_books) = 'array' 
         AND assigned_books @> jsonb_build_array(v_old_code) THEN (
          SELECT jsonb_agg(
            CASE 
              WHEN elem = to_jsonb(v_old_code) THEN to_jsonb(v_new_code)
              ELSE elem 
            END
            ORDER BY ord
          )
          FROM jsonb_array_elements(assigned_books) WITH ORDINALITY AS t(elem, ord)
        )
        ELSE assigned_books
      END,
      book_courses = CASE 
        WHEN book_courses IS NOT NULL 
         AND jsonb_typeof(book_courses) = 'object' 
         AND book_courses ? v_old_code THEN
          (book_courses - v_old_code) || jsonb_build_object(v_new_code, book_courses->v_old_code)
        ELSE book_courses
      END,
      updated_at = now()
    WHERE id = ANY(v_target_ids)
    RETURNING id
  )
  SELECT COUNT(*), array_agg(id ORDER BY id) 
  INTO v_updated_cnt, v_updated_ids 
  FROM updated_rows;

  -- 4) 기존 교재에 걸린 외래키 참조 0건 재확인 후 기존 교재 마스터 삭제
  SELECT COUNT(*) INTO v_old_unit_cnt FROM public.ams_textbook_units WHERE bookcode = v_old_code;
  SELECT COUNT(*) INTO v_ref_shares_cnt FROM public.ams_textbook_shares WHERE bookcode = v_old_code;
  SELECT COUNT(*) INTO v_ref_academy_books_cnt FROM public.ams_academy_books WHERE bookcode = v_old_code;
  SELECT COUNT(*) INTO v_ref_digital_mods_cnt FROM public.ams_digital_math_modules WHERE bookcode = v_old_code;

  IF v_old_unit_cnt <> 0 OR v_ref_shares_cnt <> 0 OR v_ref_academy_books_cnt <> 0 OR v_ref_digital_mods_cnt <> 0 THEN
    RAISE EXCEPTION '외래키 잔여 오류: 기존 코드에 대한 잔여 참조가 남아 있어 삭제를 중단합니다. (units: %, shares: %, books: %, digital: %)',
      v_old_unit_cnt, v_ref_shares_cnt, v_ref_academy_books_cnt, v_ref_digital_mods_cnt;
  END IF;

  DELETE FROM public.ams_textbooks WHERE bookcode = v_old_code;

  -- ============================================================
  -- [5단계] 백업 기반 심층 사후 검증 (Deep Assertions)
  -- ============================================================
  -- A. 대상 학생 ID 집합 100% 일치
  IF v_updated_ids IS DISTINCT FROM v_target_ids THEN
    RAISE EXCEPTION '사후검증 실패: 갱신된 학생 ID 집합이 백업 대상 ID 집합과 일치하지 않습니다.';
  END IF;

  -- B. assigned_books: 백업에서 코드만 교체한 예상 JSON과 실제 값 전체 비교
  SELECT COUNT(*) INTO v_diff_cnt
  FROM public.ams_students s
  JOIN public._backup_20261118_rpm_students b ON s.id = b.id
  WHERE s.assigned_books IS DISTINCT FROM (
    SELECT jsonb_agg(
      CASE WHEN elem = to_jsonb(v_old_code) THEN to_jsonb(v_new_code) ELSE elem END
      ORDER BY ord
    )
    FROM jsonb_array_elements(b.assigned_books) WITH ORDINALITY AS t(elem, ord)
  );

  IF v_diff_cnt <> 0 THEN
    RAISE EXCEPTION '사후검증 실패: assigned_books 값이 백업 대비 예상 변환 결과와 불일치 (%건)', v_diff_cnt;
  END IF;

  -- C. book_courses: 백업에서 키만 변경한 예상 JSON과 실제 값 전체 비교
  SELECT COUNT(*) INTO v_diff_cnt
  FROM public.ams_students s
  JOIN public._backup_20261118_rpm_students b ON s.id = b.id
  WHERE s.book_courses IS DISTINCT FROM (
    CASE 
      WHEN b.book_courses ? v_old_code THEN
        (b.book_courses - v_old_code) || jsonb_build_object(v_new_code, b.book_courses->v_old_code)
      ELSE b.book_courses
    END
  );

  IF v_diff_cnt <> 0 THEN
    RAISE EXCEPTION '사후검증 실패: book_courses 값이 백업 대비 예상 변환 결과와 불일치 (%건)', v_diff_cnt;
  END IF;

  -- D. 학생 비대상 필드(시간표, 인적사항 등) 100% 불변 검증
  SELECT COUNT(*) INTO v_diff_cnt
  FROM public.ams_students s
  JOIN public._backup_20261118_rpm_students b ON s.id = b.id
  WHERE (to_jsonb(s) - 'assigned_books' - 'book_courses' - 'updated_at')
        IS DISTINCT FROM
        (to_jsonb(b) - 'assigned_books' - 'book_courses' - 'updated_at');

  IF v_diff_cnt <> 0 THEN
    RAISE EXCEPTION '사후검증 실패: 학생의 시간표 또는 비대상 필드가 변경되었습니다. 즉시 롤백합니다. (%건)', v_diff_cnt;
  END IF;

  -- E. 단원(12개) 무결성 검증 (신규 코드/백업 대상 CTE 기반 FULL OUTER JOIN 및 전체 행 JSON 비교)
  WITH current_units AS (
    SELECT * FROM public.ams_textbook_units 
    WHERE bookcode = v_new_code OR id IN (SELECT id FROM public._backup_20261118_rpm_units)
  )
  SELECT COUNT(*) INTO v_diff_cnt
  FROM current_units u
  FULL OUTER JOIN public._backup_20261118_rpm_units b ON u.id = b.id
  WHERE u.id IS NULL 
     OR b.id IS NULL
     OR u.bookcode <> v_new_code
     OR (to_jsonb(u) - 'bookcode' - 'updated_at') IS DISTINCT FROM (to_jsonb(b) - 'bookcode' - 'updated_at');

  IF v_diff_cnt <> 0 THEN
    RAISE EXCEPTION '사후검증 실패: 갱신된 단원 데이터에 원본 대비 불일치 발견 (%건)', v_diff_cnt;
  END IF;

  -- F. 신규 교재 메타데이터 무결성 검증
  SELECT COUNT(*) INTO v_diff_cnt
  FROM public.ams_textbooks tb
  JOIN public._backup_20261118_rpm_textbooks b ON tb.bookcode = v_new_code
  WHERE (to_jsonb(tb) - 'bookcode' - 'updated_at') 
        IS DISTINCT FROM 
        (to_jsonb(b) - 'bookcode' - 'updated_at');

  IF v_diff_cnt <> 0 THEN
    RAISE EXCEPTION '사후검증 실패: 신규 교재 마스터 메타데이터가 원본과 일치하지 않습니다.';
  END IF;

  -- G. 최종 집계 검증
  SELECT COUNT(*) INTO v_old_tb_cnt FROM public.ams_textbooks WHERE bookcode = v_old_code;
  SELECT COUNT(*) INTO v_new_tb_cnt FROM public.ams_textbooks WHERE bookcode = v_new_code;
  SELECT COUNT(*) INTO v_old_unit_cnt FROM public.ams_textbook_units WHERE bookcode = v_old_code;
  SELECT COUNT(*) INTO v_new_unit_cnt FROM public.ams_textbook_units WHERE bookcode = v_new_code;

  SELECT COUNT(*) INTO v_student_old_assigned_cnt FROM public.ams_students WHERE assigned_books @> jsonb_build_array(v_old_code);
  SELECT COUNT(*) INTO v_student_old_courses_cnt FROM public.ams_students WHERE book_courses ? v_old_code;
  SELECT COUNT(*) INTO v_student_new_assigned_cnt FROM public.ams_students WHERE assigned_books @> jsonb_build_array(v_new_code);
  SELECT COUNT(*) INTO v_student_new_courses_cnt FROM public.ams_students WHERE book_courses ? v_new_code;

  IF v_old_tb_cnt <> 0 OR v_new_tb_cnt <> 1 THEN RAISE EXCEPTION '사후검증 실패: 교재 마스터 최종 상태 이상'; END IF;
  IF v_old_unit_cnt <> 0 OR v_new_unit_cnt <> 12 THEN RAISE EXCEPTION '사후검증 실패: 단원 목차 최종 상태 이상'; END IF;
  IF v_student_old_assigned_cnt <> 0 OR v_student_old_courses_cnt <> 0 THEN RAISE EXCEPTION '사후검증 실패: 기존 코드가 학생 데이터에 잔존함'; END IF;
  IF v_student_new_assigned_cnt <> 19 OR v_student_new_courses_cnt <> 16 THEN RAISE EXCEPTION '사후검증 실패: 신규 코드 학생 최종 집계 불일치'; END IF;

  -- ============================================================
  -- [6단계] 복구 검증용 변경 직후 스냅샷 테이블 생성
  -- ============================================================
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = '_backup_20261118_rpm_students_post') THEN
    RAISE EXCEPTION '백업 중단: public._backup_20261118_rpm_students_post 테이블이 이미 존재합니다.';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = '_backup_20261118_rpm_units_post') THEN
    RAISE EXCEPTION '백업 중단: public._backup_20261118_rpm_units_post 테이블이 이미 존재합니다.';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = '_backup_20261118_rpm_textbooks_post') THEN
    RAISE EXCEPTION '백업 중단: public._backup_20261118_rpm_textbooks_post 테이블이 이미 존재합니다.';
  END IF;

  CREATE TABLE public._backup_20261118_rpm_students_post AS SELECT * FROM public.ams_students WHERE id = ANY(v_target_ids);
  CREATE TABLE public._backup_20261118_rpm_units_post AS SELECT * FROM public.ams_textbook_units WHERE bookcode = v_new_code;
  CREATE TABLE public._backup_20261118_rpm_textbooks_post AS SELECT * FROM public.ams_textbooks WHERE bookcode = v_new_code;

  REVOKE ALL ON public._backup_20261118_rpm_students_post FROM PUBLIC;
  REVOKE ALL ON public._backup_20261118_rpm_units_post FROM PUBLIC;
  REVOKE ALL ON public._backup_20261118_rpm_textbooks_post FROM PUBLIC;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON public._backup_20261118_rpm_students_post, public._backup_20261118_rpm_units_post, public._backup_20261118_rpm_textbooks_post FROM anon;';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON public._backup_20261118_rpm_students_post, public._backup_20261118_rpm_units_post, public._backup_20261118_rpm_textbooks_post FROM authenticated;';
  END IF;

  RAISE NOTICE '✅ [마이그레이션 성공] 교재코드 변경, 단원 12개 이전, 학생 19명 데이터 갱신 및 비대상 필드 무결성이 완벽히 검증되었습니다.';
END $$;

COMMIT;
