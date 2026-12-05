-- 퀴즈 요청 조건 필터(소단원 section_names, 제외 페이지 구간 excluded_ranges 등) 저장용 JSONB 컬럼 추가
-- NULL이면 기존과 동일하게 bookcode + start_page~end_page 전체에서 출제 (하위 호환)

ALTER TABLE public.ams_quiz_requests
  ADD COLUMN IF NOT EXISTS filters_json jsonb;

COMMENT ON COLUMN public.ams_quiz_requests.filters_json IS
  '선택적 출제 필터: { "section_names"?: string[], "excluded_ranges"?: Array<{ "start_page": number, "end_page": number }> }';
