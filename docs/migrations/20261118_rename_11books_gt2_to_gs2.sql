-- ============================================================
-- 11권 일괄 교재코드 마이그레이션: gt2 -> gs2
-- 대상: 공수2 교재 11권 일괄 치환
-- 파일명: docs/migrations/20261118_rename_11books_gt2_to_gs2.sql
-- ============================================================

BEGIN;

SET LOCAL lock_timeout = '5s';

DO $$
DECLARE
  v_old_tb_cnt INT;
  v_new_tb_cnt INT;
  v_old_unit_cnt INT;
  v_new_unit_cnt INT;
  v_unit_mismatch_cnt INT;
  
  v_ref_shares_cnt INT;
  v_ref_academy_books_old_cnt INT;
  v_ref_academy_books_new_cnt INT;
  v_ref_v3_old_cnt INT;
  v_ref_digital_cnt INT;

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
  -- [1단계] 배타적 테이블 잠금 획득 (트랜잭션 전체 보호)
  -- ============================================================
  LOCK TABLE public.ams_textbooks IN EXCLUSIVE MODE;
  LOCK TABLE public.ams_textbook_units IN EXCLUSIVE MODE;
  LOCK TABLE public.ams_textbook_shares IN EXCLUSIVE MODE;
  LOCK TABLE public.ams_academy_books IN EXCLUSIVE MODE;
  LOCK TABLE public.student_book_assignments_v3 IN EXCLUSIVE MODE;
  LOCK TABLE public.ams_digital_math_modules IN EXCLUSIVE MODE;
  LOCK TABLE public.ams_students IN SHARE ROW EXCLUSIVE MODE;

  -- ============================================================
  -- [2단계] 매핑 임시 테이블 생성 및 11쌍 등록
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
  -- [3단계] 실행 직전 사전 조건 및 충돌 검사
  -- ============================================================

  -- 1) 교재 마스터 건수 검사 (기존 11건, 신규 0건)
  SELECT COUNT(*) INTO v_old_tb_cnt
  FROM public.ams_textbooks
  WHERE bookcode IN (SELECT old_code FROM temp_gt2_gs2_map);

  SELECT COUNT(*) INTO v_new_tb_cnt
  FROM public.ams_textbooks
  WHERE bookcode IN (SELECT new_code FROM temp_gt2_gs2_map);

  IF v_old_tb_cnt <> 11 THEN
    RAISE EXCEPTION '사전검증 실패: 기존 교재 마스터가 11건이 아님 (%건)', v_old_tb_cnt;
  END IF;
  IF v_new_tb_cnt <> 0 THEN
    RAISE EXCEPTION '사전검증 실패: 신규 교재코드가 이미 마스터에 존재함 (%건)', v_new_tb_cnt;
  END IF;

  -- 2) 단원 수 검사 (기존 총합 87개, 신규 0개, 교재별 단원 수 매핑 일치 여부)
  SELECT COUNT(*) INTO v_old_unit_cnt
  FROM public.ams_textbook_units
  WHERE bookcode IN (SELECT old_code FROM temp_gt2_gs2_map);

  SELECT COUNT(*) INTO v_new_unit_cnt
  FROM public.ams_textbook_units
  WHERE bookcode IN (SELECT new_code FROM temp_gt2_gs2_map);

  IF v_old_unit_cnt <> 87 THEN
    RAISE EXCEPTION '사전검증 실패: 기존 교재 단원 총합이 87개가 아님 (%개)', v_old_unit_cnt;
  END IF;
  IF v_new_unit_cnt <> 0 THEN
    RAISE EXCEPTION '사전검증 실패: 신규 교재코드 단원이 이미 존재함 (%개)', v_new_unit_cnt;
  END IF;

  SELECT COUNT(*) INTO v_unit_mismatch_cnt
  FROM temp_gt2_gs2_map m
  LEFT JOIN (
    SELECT bookcode, COUNT(*) AS cnt
    FROM public.ams_textbook_units
    GROUP BY bookcode
  ) u ON m.old_code = u.bookcode
  WHERE COALESCE(u.cnt, 0) <> m.expected_units;

  IF v_unit_mismatch_cnt <> 0 THEN
    RAISE EXCEPTION '사전검증 실패: 교재별 기대 단원 수와 실제 단원 수 불일치 (%개 교재)', v_unit_mismatch_cnt;
  END IF;

  -- 3) 타 참조 테이블 사전 검사
  SELECT COUNT(*) INTO v_ref_shares_cnt
  FROM public.ams_textbook_shares
  WHERE bookcode IN (SELECT old_code FROM temp_gt2_gs2_map UNION SELECT new_code FROM temp_gt2_gs2_map);

  IF v_ref_shares_cnt <> 0 THEN
    RAISE EXCEPTION '사전검증 실패: ams_textbook_shares에 레코드 존재 (%건)', v_ref_shares_cnt;
  END IF;

  SELECT COUNT(*) INTO v_ref_digital_cnt
  FROM public.ams_digital_math_modules
  WHERE bookcode IN (SELECT old_code FROM temp_gt2_gs2_map UNION SELECT new_code FROM temp_gt2_gs2_map);

  IF v_ref_digital_cnt <> 0 THEN
    RAISE EXCEPTION '사전검증 실패: ams_digital_math_modules에 레코드 존재 (%건)', v_ref_digital_cnt;
  END IF;

  SELECT COUNT(*) INTO v_ref_academy_books_old_cnt
  FROM public.ams_academy_books
  WHERE bookcode IN (SELECT old_code FROM temp_gt2_gs2_map);

  SELECT COUNT(*) INTO v_ref_academy_books_new_cnt
  FROM public.ams_academy_books
  WHERE bookcode IN (SELECT new_code FROM temp_gt2_gs2_map);

  IF v_ref_academy_books_old_cnt <> 0 OR v_ref_academy_books_new_cnt <> 0 THEN
    RAISE EXCEPTION '사전검증 실패: ams_academy_books 상태 이상 (old: %건, new: %건)',
      v_ref_academy_books_old_cnt, v_ref_academy_books_new_cnt;
  END IF;

  -- student_book_assignments_v3: 기존 코드는 0건이어야 함
  SELECT COUNT(*) INTO v_ref_v3_old_cnt
  FROM public.student_book_assignments_v3
  WHERE bookcode IN (SELECT old_code FROM temp_gt2_gs2_map);

  IF v_ref_v3_old_cnt <> 0 THEN
    RAISE EXCEPTION '사전검증 실패: student_book_assignments_v3에 기존 코드 레코드 존재 (%건)', v_ref_v3_old_cnt;
  END IF;

  -- 4) 학생 배정/진도 집계 및 신규 코드 충돌 검사
  SELECT COUNT(*) INTO v_student_new_assigned_cnt
  FROM public.ams_students s,
       jsonb_array_elements_text(CASE WHEN jsonb_typeof(s.assigned_books) = 'array' THEN s.assigned_books ELSE '[]'::jsonb END) elem
  WHERE elem IN (SELECT new_code FROM temp_gt2_gs2_map);

  SELECT COUNT(*) INTO v_student_new_courses_cnt
  FROM public.ams_students s,
       jsonb_object_keys(CASE WHEN jsonb_typeof(s.book_courses) = 'object' THEN s.book_courses ELSE '{}'::jsonb END) k
  WHERE k IN (SELECT new_code FROM temp_gt2_gs2_map);

  IF v_student_new_assigned_cnt <> 0 OR v_student_new_courses_cnt <> 0 THEN
    RAISE EXCEPTION '사전검증 실패: 신규 교재코드가 학생 데이터에 이미 존재함 (배정: %건, 진도: %건)',
      v_student_new_assigned_cnt, v_student_new_courses_cnt;
  END IF;

  SELECT COUNT(*) INTO v_student_conflict_cnt
  FROM public.ams_students s
  WHERE EXISTS (
    SELECT 1 FROM temp_gt2_gs2_map m
    WHERE (
      (s.assigned_books @> jsonb_build_array(m.old_code) OR s.book_courses ? m.old_code)
      AND
      (s.assigned_books @> jsonb_build_array(m.new_code) OR s.book_courses ? m.new_code)
    )
  );

  IF v_student_conflict_cnt <> 0 THEN
    RAISE EXCEPTION '사전검증 실패: 동일 학생에게 기존/신규 코드 충돌 발견 (%건)', v_student_conflict_cnt;
  END IF;

  -- 5) 대상 학생 추출 및 건수 검증 (고유 학생 합집합 19명)
  SELECT array_agg(DISTINCT id ORDER BY id) INTO v_target_ids
  FROM public.ams_students s
  WHERE EXISTS (
    SELECT 1 FROM temp_gt2_gs2_map m
    WHERE s.assigned_books @> jsonb_build_array(m.old_code)
       OR s.book_courses ? m.old_code
  );

  IF cardinality(v_target_ids) <> 19 THEN
    RAISE EXCEPTION '사전검증 실패: 대상 학생 합집합이 19명이 아님 (%명)', cardinality(v_target_ids);
  END IF;

  -- 6) 대상 학생 19명의 JSON 구조 정상성 검사
  SELECT COUNT(*) INTO v_student_invalid_json_cnt
  FROM public.ams_students
  WHERE id = ANY(v_target_ids)
    AND (assigned_books IS NULL 
      OR jsonb_typeof(assigned_books) <> 'array' 
      OR (book_courses IS NOT NULL AND jsonb_typeof(book_courses) <> 'object'));

  IF v_student_invalid_json_cnt <> 0 THEN
    RAISE EXCEPTION '사전검증 실패: 대상 학생 중 assigned_books/book_courses JSON 구조 이상 (%명)', v_student_invalid_json_cnt;
  END IF;

  -- 7) 교재별 배정 및 진도 건수 사전 검증 (합산 46건 / 44건)
  SELECT SUM((SELECT count(*) FROM public.ams_students s WHERE s.assigned_books @> jsonb_build_array(m.old_code)))
  INTO v_student_old_assigned_cnt
  FROM temp_gt2_gs2_map m;

  SELECT SUM((SELECT count(*) FROM public.ams_students s WHERE s.book_courses ? m.old_code))
  INTO v_student_old_courses_cnt
  FROM temp_gt2_gs2_map m;

  IF v_student_old_assigned_cnt <> 46 OR v_student_old_courses_cnt <> 44 THEN
    RAISE EXCEPTION '사전검증 실패: 기존 배정 합산(기대 46, 실제 %) 또는 진도 합산(기대 44, 실제 %) 불일치',
      v_student_old_assigned_cnt, v_student_old_courses_cnt;
  END IF;

  -- ============================================================
  -- [4단계] 지속 가능한 영구 백업 테이블 생성 (11권 전용 테이블)
  -- ============================================================
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = '_backup_20261118_11books_gt2_textbooks') THEN
    RAISE EXCEPTION '백업 중단: public._backup_20261118_11books_gt2_textbooks 테이블이 이미 존재합니다. 확인 후 정리해 주세요.';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = '_backup_20261118_11books_gt2_units') THEN
    RAISE EXCEPTION '백업 중단: public._backup_20261118_11books_gt2_units 테이블이 이미 존재합니다. 확인 후 정리해 주세요.';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = '_backup_20261118_11books_gt2_academy_books') THEN
    RAISE EXCEPTION '백업 중단: public._backup_20261118_11books_gt2_academy_books 테이블이 이미 존재합니다. 확인 후 정리해 주세요.';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = '_backup_20261118_11books_gt2_students') THEN
    RAISE EXCEPTION '백업 중단: public._backup_20261118_11books_gt2_students 테이블이 이미 존재합니다. 확인 후 정리해 주세요.';
  END IF;

  CREATE TABLE public._backup_20261118_11books_gt2_textbooks AS 
  SELECT * FROM public.ams_textbooks WHERE bookcode IN (SELECT old_code FROM temp_gt2_gs2_map);

  CREATE TABLE public._backup_20261118_11books_gt2_units AS 
  SELECT * FROM public.ams_textbook_units WHERE bookcode IN (SELECT old_code FROM temp_gt2_gs2_map);

  CREATE TABLE public._backup_20261118_11books_gt2_academy_books AS 
  SELECT * FROM public.ams_academy_books WHERE bookcode IN (SELECT old_code FROM temp_gt2_gs2_map);

  CREATE TABLE public._backup_20261118_11books_gt2_students AS 
  SELECT * FROM public.ams_students WHERE id = ANY(v_target_ids);

  REVOKE ALL ON public._backup_20261118_11books_gt2_textbooks FROM PUBLIC;
  REVOKE ALL ON public._backup_20261118_11books_gt2_units FROM PUBLIC;
  REVOKE ALL ON public._backup_20261118_11books_gt2_academy_books FROM PUBLIC;
  REVOKE ALL ON public._backup_20261118_11books_gt2_students FROM PUBLIC;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON public._backup_20261118_11books_gt2_textbooks, public._backup_20261118_11books_gt2_units, public._backup_20261118_11books_gt2_academy_books, public._backup_20261118_11books_gt2_students FROM anon;';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON public._backup_20261118_11books_gt2_textbooks, public._backup_20261118_11books_gt2_units, public._backup_20261118_11books_gt2_academy_books, public._backup_20261118_11books_gt2_students FROM authenticated;';
  END IF;

  SELECT COUNT(*) INTO v_backup_cnt FROM public._backup_20261118_11books_gt2_students;
  IF v_backup_cnt <> 19 THEN RAISE EXCEPTION '백업 검증 실패: 백업 학생 수가 19명이 아님 (%명)', v_backup_cnt; END IF;

  -- ============================================================
  -- [5단계] DML 실행
  -- ============================================================

  -- 1) 신규 교재 마스터 11권 복제 삽입 (13개 열 전수 매핑)
  INSERT INTO public.ams_textbooks (
    bookcode, title, grade, category, publisher, e_period,
    status, share_scope, share_status, has_problem_data,
    created_by_academy_id, created_at, updated_at
  )
  SELECT 
    m.new_code, b.title, b.grade, b.category, b.publisher, b.e_period,
    b.status, b.share_scope, b.share_status, b.has_problem_data,
    b.created_by_academy_id, b.created_at, now()
  FROM public._backup_20261118_11books_gt2_textbooks b
  JOIN temp_gt2_gs2_map m ON b.bookcode = m.old_code;

  -- 2) 단원 87개 교재코드 일괄 이전
  UPDATE public.ams_textbook_units u
  SET bookcode = m.new_code, updated_at = now()
  FROM temp_gt2_gs2_map m
  WHERE u.bookcode = m.old_code;

  -- 3) ams_academy_books 교재코드 이전 (해당되는 경우)
  UPDATE public.ams_academy_books a
  SET bookcode = m.new_code, updated_at = now()
  FROM temp_gt2_gs2_map m
  WHERE a.bookcode = m.old_code;

  -- 4) 학생 assigned_books(순서 보존) 및 book_courses(값 보존) 치환
  -- ams_students 테이블에는 updated_at 컬럼이 없으므로 일절 지정하지 않음
  WITH updated_rows AS (
    UPDATE public.ams_students s
    SET 
      assigned_books = CASE 
        WHEN s.assigned_books IS NOT NULL AND jsonb_typeof(s.assigned_books) = 'array' THEN (
          SELECT COALESCE(
            jsonb_agg(
              COALESCE(to_jsonb(m.new_code), t.elem)
              ORDER BY t.ord
            ),
            '[]'::jsonb
          )
          FROM jsonb_array_elements(s.assigned_books) WITH ORDINALITY AS t(elem, ord)
          LEFT JOIN temp_gt2_gs2_map m ON m.old_code = (t.elem #>> '{}')
        )
        ELSE s.assigned_books
      END,
      book_courses = CASE 
        WHEN s.book_courses IS NOT NULL AND jsonb_typeof(s.book_courses) = 'object' THEN (
          SELECT COALESCE(
            jsonb_object_agg(
              COALESCE(m.new_code, kv.key),
              kv.value
            ),
            '{}'::jsonb
          )
          FROM jsonb_each(s.book_courses) AS kv
          LEFT JOIN temp_gt2_gs2_map m ON m.old_code = kv.key
        )
        ELSE s.book_courses
      END
    WHERE s.id = ANY(v_target_ids)
    RETURNING s.id
  )
  SELECT COUNT(*), array_agg(id ORDER BY id) 
  INTO v_updated_cnt, v_updated_ids 
  FROM updated_rows;

  -- 5) 기존 교재에 걸린 외래키 참조 0건 재확인 후 기존 교재 마스터 11권 삭제
  SELECT COUNT(*) INTO v_old_unit_cnt FROM public.ams_textbook_units WHERE bookcode IN (SELECT old_code FROM temp_gt2_gs2_map);
  SELECT COUNT(*) INTO v_ref_shares_cnt FROM public.ams_textbook_shares WHERE bookcode IN (SELECT old_code FROM temp_gt2_gs2_map);
  SELECT COUNT(*) INTO v_ref_academy_books_old_cnt FROM public.ams_academy_books WHERE bookcode IN (SELECT old_code FROM temp_gt2_gs2_map);
  SELECT COUNT(*) INTO v_ref_digital_cnt FROM public.ams_digital_math_modules WHERE bookcode IN (SELECT old_code FROM temp_gt2_gs2_map);

  IF v_old_unit_cnt <> 0 OR v_ref_shares_cnt <> 0 OR v_ref_academy_books_old_cnt <> 0 OR v_ref_digital_cnt <> 0 THEN
    RAISE EXCEPTION '외래키 잔여 오류: 기존 코드에 대한 잔여 참조가 남아 있어 삭제를 중단합니다. (units: %, shares: %, books: %, digital: %)',
      v_old_unit_cnt, v_ref_shares_cnt, v_ref_academy_books_old_cnt, v_ref_digital_cnt;
  END IF;

  DELETE FROM public.ams_textbooks WHERE bookcode IN (SELECT old_code FROM temp_gt2_gs2_map);

  -- ============================================================
  -- [6단계] 백업 기반 심층 사후 검증 (Deep Assertions)
  -- ============================================================

  -- A. 대상 학생 ID 집합 100% 일치
  IF v_updated_ids IS DISTINCT FROM v_target_ids THEN
    RAISE EXCEPTION '사후검증 실패: 갱신된 학생 ID 집합이 백업 대상 ID 집합과 일치하지 않습니다.';
  END IF;

  -- B. assigned_books: 백업에서 매핑으로 교체한 예상 JSON과 실제 값 전체 비교 (SQL NULL과 [] 엄격 구분)
  SELECT COUNT(*) INTO v_diff_cnt
  FROM public.ams_students s
  JOIN public._backup_20261118_11books_gt2_students b ON s.id = b.id
  WHERE s.assigned_books IS DISTINCT FROM (
    CASE 
      WHEN b.assigned_books IS NOT NULL AND jsonb_typeof(b.assigned_books) = 'array' THEN (
        SELECT COALESCE(
          jsonb_agg(
            COALESCE(to_jsonb(m.new_code), t.elem)
            ORDER BY t.ord
          ),
          '[]'::jsonb
        )
        FROM jsonb_array_elements(b.assigned_books) WITH ORDINALITY AS t(elem, ord)
        LEFT JOIN temp_gt2_gs2_map m ON m.old_code = (t.elem #>> '{}')
      )
      ELSE b.assigned_books
    END
  );

  IF v_diff_cnt <> 0 THEN
    RAISE EXCEPTION '사후검증 실패: assigned_books 값이 백업 대비 예상 변환 결과와 불일치 (%건)', v_diff_cnt;
  END IF;

  -- C. book_courses: 백업에서 매핑으로 키 교체한 예상 JSON과 실제 값 전체 비교 (SQL NULL과 {} 엄격 구분)
  SELECT COUNT(*) INTO v_diff_cnt
  FROM public.ams_students s
  JOIN public._backup_20261118_11books_gt2_students b ON s.id = b.id
  WHERE s.book_courses IS DISTINCT FROM (
    CASE 
      WHEN b.book_courses IS NOT NULL AND jsonb_typeof(b.book_courses) = 'object' THEN (
        SELECT COALESCE(
          jsonb_object_agg(
            COALESCE(m.new_code, kv.key),
            kv.value
          ),
          '{}'::jsonb
        )
        FROM jsonb_each(b.book_courses) AS kv
        LEFT JOIN temp_gt2_gs2_map m ON m.old_code = kv.key
      )
      ELSE b.book_courses
    END
  );

  IF v_diff_cnt <> 0 THEN
    RAISE EXCEPTION '사후검증 실패: book_courses 값이 백업 대비 예상 변환 결과와 불일치 (%건)', v_diff_cnt;
  END IF;

  -- D. 학생 비대상 필드(시간표, 요일, 이름 등) 100% 불변 검증
  SELECT COUNT(*) INTO v_diff_cnt
  FROM public.ams_students s
  JOIN public._backup_20261118_11books_gt2_students b ON s.id = b.id
  WHERE (to_jsonb(s) - 'assigned_books' - 'book_courses')
        IS DISTINCT FROM
        (to_jsonb(b) - 'assigned_books' - 'book_courses');

  IF v_diff_cnt <> 0 THEN
    RAISE EXCEPTION '사후검증 실패: 학생의 시간표 또는 비대상 필드가 변경되었습니다. 즉시 롤백합니다. (%건)', v_diff_cnt;
  END IF;

  -- E. 단원(87개) 무결성 검증 (신규 코드/백업 대상 CTE 기반 FULL OUTER JOIN 및 전체 행 JSON 비교)
  WITH current_units AS (
    SELECT * FROM public.ams_textbook_units 
    WHERE bookcode IN (SELECT new_code FROM temp_gt2_gs2_map)
       OR id IN (SELECT id FROM public._backup_20261118_11books_gt2_units)
  )
  SELECT COUNT(*) INTO v_diff_cnt
  FROM current_units u
  FULL OUTER JOIN (
    SELECT b.*, m.new_code AS expected_new_code
    FROM public._backup_20261118_11books_gt2_units b
    JOIN temp_gt2_gs2_map m ON b.bookcode = m.old_code
  ) b ON u.id = b.id
  WHERE u.id IS NULL 
     OR b.id IS NULL
     OR u.bookcode <> b.expected_new_code
     OR (to_jsonb(u) - 'bookcode' - 'updated_at') IS DISTINCT FROM (to_jsonb(b) - 'bookcode' - 'expected_new_code' - 'updated_at');

  IF v_diff_cnt <> 0 THEN
    RAISE EXCEPTION '사후검증 실패: 갱신된 단원 데이터에 원본 대비 불일치 발견 (%건)', v_diff_cnt;
  END IF;

  -- F. ams_academy_books 무결성 검증
  WITH current_ab AS (
    SELECT * FROM public.ams_academy_books
    WHERE id IN (SELECT id FROM public._backup_20261118_11books_gt2_academy_books)
  )
  SELECT COUNT(*) INTO v_diff_cnt
  FROM current_ab a
  FULL OUTER JOIN (
    SELECT b.*, m.new_code AS expected_new_code
    FROM public._backup_20261118_11books_gt2_academy_books b
    JOIN temp_gt2_gs2_map m ON b.bookcode = m.old_code
  ) b ON a.id = b.id
  WHERE a.id IS NULL
     OR b.id IS NULL
     OR a.bookcode <> b.expected_new_code
     OR (to_jsonb(a) - 'bookcode' - 'updated_at') IS DISTINCT FROM (to_jsonb(b) - 'bookcode' - 'expected_new_code' - 'updated_at');

  IF v_diff_cnt <> 0 THEN
    RAISE EXCEPTION '사후검증 실패: 갱신된 ams_academy_books 데이터 불일치 (%건)', v_diff_cnt;
  END IF;

  -- G. 신규 교재 11권 메타데이터 무결성 검증
  SELECT COUNT(*) INTO v_diff_cnt
  FROM public.ams_textbooks tb
  JOIN (
    SELECT b.*, m.new_code AS expected_new_code
    FROM public._backup_20261118_11books_gt2_textbooks b
    JOIN temp_gt2_gs2_map m ON b.bookcode = m.old_code
  ) b ON tb.bookcode = b.expected_new_code
  WHERE (to_jsonb(tb) - 'bookcode' - 'updated_at') 
        IS DISTINCT FROM 
        (to_jsonb(b) - 'bookcode' - 'expected_new_code' - 'updated_at');

  IF v_diff_cnt <> 0 THEN
    RAISE EXCEPTION '사후검증 실패: 신규 교재 마스터 메타데이터가 원본과 일치하지 않습니다. (%건)', v_diff_cnt;
  END IF;

  -- H. 최종 집계 검증 (교재 11권, 단원 87개, 배정 합산 46건, 진도 합산 44건)
  SELECT COUNT(*) INTO v_old_tb_cnt FROM public.ams_textbooks WHERE bookcode IN (SELECT old_code FROM temp_gt2_gs2_map);
  SELECT COUNT(*) INTO v_new_tb_cnt FROM public.ams_textbooks WHERE bookcode IN (SELECT new_code FROM temp_gt2_gs2_map);
  SELECT COUNT(*) INTO v_old_unit_cnt FROM public.ams_textbook_units WHERE bookcode IN (SELECT old_code FROM temp_gt2_gs2_map);
  SELECT COUNT(*) INTO v_new_unit_cnt FROM public.ams_textbook_units WHERE bookcode IN (SELECT new_code FROM temp_gt2_gs2_map);

  IF v_old_tb_cnt <> 0 OR v_new_tb_cnt <> 11 THEN
    RAISE EXCEPTION '사후검증 실패: 교재 마스터 최종 상태 이상 (old: %, new: %)', v_old_tb_cnt, v_new_tb_cnt;
  END IF;
  IF v_old_unit_cnt <> 0 OR v_new_unit_cnt <> 87 THEN
    RAISE EXCEPTION '사후검증 실패: 단원 목차 최종 상태 이상 (old: %, new: %)', v_old_unit_cnt, v_new_unit_cnt;
  END IF;

  SELECT SUM((SELECT count(*) FROM public.ams_students s WHERE s.assigned_books @> jsonb_build_array(m.new_code)))
  INTO v_student_new_assigned_cnt
  FROM temp_gt2_gs2_map m;

  SELECT SUM((SELECT count(*) FROM public.ams_students s WHERE s.book_courses ? m.new_code))
  INTO v_student_new_courses_cnt
  FROM temp_gt2_gs2_map m;

  IF v_student_new_assigned_cnt <> 46 OR v_student_new_courses_cnt <> 44 THEN
    RAISE EXCEPTION '사후검증 실패: 신규 코드 학생 배정 합산(기대 46, 실제 %) 또는 진도 합산(기대 44, 실제 %) 불일치',
      v_student_new_assigned_cnt, v_student_new_courses_cnt;
  END IF;

  -- ============================================================
  -- [7단계] 복구 검증용 변경 직후 스냅샷 테이블 생성
  -- ============================================================
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = '_backup_20261118_11books_gt2_students_post') THEN
    RAISE EXCEPTION '백업 중단: public._backup_20261118_11books_gt2_students_post 테이블이 이미 존재합니다.';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = '_backup_20261118_11books_gt2_units_post') THEN
    RAISE EXCEPTION '백업 중단: public._backup_20261118_11books_gt2_units_post 테이블이 이미 존재합니다.';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = '_backup_20261118_11books_gt2_academy_books_post') THEN
    RAISE EXCEPTION '백업 중단: public._backup_20261118_11books_gt2_academy_books_post 테이블이 이미 존재합니다.';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = '_backup_20261118_11books_gt2_textbooks_post') THEN
    RAISE EXCEPTION '백업 중단: public._backup_20261118_11books_gt2_textbooks_post 테이블이 이미 존재합니다.';
  END IF;

  CREATE TABLE public._backup_20261118_11books_gt2_students_post AS SELECT * FROM public.ams_students WHERE id = ANY(v_target_ids);
  CREATE TABLE public._backup_20261118_11books_gt2_units_post AS SELECT * FROM public.ams_textbook_units WHERE bookcode IN (SELECT new_code FROM temp_gt2_gs2_map);
  CREATE TABLE public._backup_20261118_11books_gt2_academy_books_post AS SELECT * FROM public.ams_academy_books WHERE bookcode IN (SELECT new_code FROM temp_gt2_gs2_map);
  CREATE TABLE public._backup_20261118_11books_gt2_textbooks_post AS SELECT * FROM public.ams_textbooks WHERE bookcode IN (SELECT new_code FROM temp_gt2_gs2_map);

  REVOKE ALL ON public._backup_20261118_11books_gt2_students_post FROM PUBLIC;
  REVOKE ALL ON public._backup_20261118_11books_gt2_units_post FROM PUBLIC;
  REVOKE ALL ON public._backup_20261118_11books_gt2_academy_books_post FROM PUBLIC;
  REVOKE ALL ON public._backup_20261118_11books_gt2_textbooks_post FROM PUBLIC;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON public._backup_20261118_11books_gt2_students_post, public._backup_20261118_11books_gt2_units_post, public._backup_20261118_11books_gt2_academy_books_post, public._backup_20261118_11books_gt2_textbooks_post FROM anon;';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON public._backup_20261118_11books_gt2_students_post, public._backup_20261118_11books_gt2_units_post, public._backup_20261118_11books_gt2_academy_books_post, public._backup_20261118_11books_gt2_textbooks_post FROM authenticated;';
  END IF;

  RAISE NOTICE '✅ [11권 마이그레이션 성공] 교재 11권 코드 변경, 단원 87개 이전, 학생 19명(배정 46건/진도 44건) 데이터 갱신 및 무결성이 완벽히 검증되었습니다.';
END $$;

COMMIT;
