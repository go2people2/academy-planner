# Academy Planner (AMS) 로드맵 및 진행 현황

> 최종 업데이트: 2026-12-22

---

## 1. 진행 중: AMF 전용 기기 인증 및 라이선스 분리 (3단계 계획)

### 공통 원칙 및 조건
- `app_type`이 없는 기존 HokmaNote 요청은 현재와 동일하게 동작 유지
- 요청 payload의 `app_type`을 신뢰하지 않고 DB 코드/기기의 `module_code`로 판정
- AMF 기기 수 제한(`max_devices`)은 HokmaNote와 `module_code`별로 별도 카운트
- AMF 모듈 기본값은 OFF (`inactive`)
- `academy_modules` 등 관련 테이블의 기존 RLS(`FOR ALL TO public USING (false) WITH CHECK (false)`) 유지 및 마스터 `PATCH`는 `verifyMasterAuth` 통과 후에만 처리

---

### [1단계] DB (`module_code`에 `'amf'` 허용, RPC) + 마스터 AMF 모듈 ON/OFF · 만료일 · 기기 수 제한
- **진행 상태:** ✅ **구현 및 Supabase SQL 마이그레이션 반영 완료**
- **완료된 작업:**
  - [x] `sql/20261218_add_amf_module_support.sql` 작성 (CHECK 제약조건 확장, `rpc_activate_device_with_code` 갱신, 기존 함수 주석 백업 및 롤백 SQL 포함)
  - [x] `types/modules.ts` — `ModuleCode`에 `'amf'` 추가 및 `AcademyModuleOverview`에 `amf_*` 필드 분리
  - [x] `lib/server/masterModulesHelper.ts` — `hokmanote` / `amf` 기기 목록·기기 수·인증 요약 분리 집계 (`amf` 기본값 `inactive`)
  - [x] `app/api/master/modules/route.ts` — `verifyMasterAuth` 이후 `amf` 상태·만료일·유예기간·기기 수 저장 지원
  - [x] 마스터 UI (`app/master/components/HokmaLicenseSection.tsx`, `app/master/hooks/useMasterModules.ts`, `app/master/components/ModuleManageModal.tsx`, `app/master/components/ModuleOverviewTab.tsx`, `app/master/page.tsx`) — AMF ON/OFF, 허용 기기 수, 만료일·유예기간 편집 및 목록 컬럼 표시
  - [x] `npx tsc --noEmit` 타입체크 통과
- **남은 작업 (재개 시 여기서부터 진행):**
  - [ ] 오답노트(HokmaNote) 새 설치 코드 설치 정상 동작 사전 확인
  - [ ] Supabase SQL Editor에서 `sql/20261218_add_amf_module_support.sql` 실행 (STEP 1~3)
  - [ ] 마스터 페이지에서 AMF 기본값 OFF, ON/OFF 전환, 만료일, 기기 수 저장 확인
  - [ ] 1단계 변경사항 커밋 (현재 로컬 워킹 트리에만 반영된 상태)

---

### [2단계] `AMF-` 코드 발급 + `activate`의 `app_type`과 코드 `module_code` 일치 검증
- **진행 상태:** ✅ **코드 구현 및 타입체크 완료**
- **계획 내용:**
  - `lib/server/hokmaCodeCrypto.ts`: `AMF-XXXX-XXXX-XXXX-XXXX` 코드 생성 및 정규화 추가 (`HN-` 기존 동작 유지)
  - `app/api/master/activation-codes/route.ts` & 마스터 코드 발급 UI: `module_code = 'amf'` 전용 코드 발급·조회·폐기 분리
  - `app/api/app/v1/activate/route.ts`:
    - 입력 코드 해시로 DB `vCode.module_code` 판정 (`app_type` 단독 신뢰 금지)
    - `app_type` 미전달 시 `hokmanote` 코드만 허용 (기존 호크마노트 호환)
    - `app_type` 전달 시 `vCode.module_code === app_type` 일치 검증, 불일치 시 거절
    - `vCode.module_code` 기준으로 라이선스 검증 (만료/정지 시 403) 및 응답에 `app_type`, `license_status`, `expires_at` 포함

---

### [3단계] `refresh-token`, `license-check` 응답 필드 + 데이터 API의 `module_code` 기준 403
- **진행 상태:** ✅ **코드 구현 및 Production 배포 완료 (`a0cf809`)**
- **계획 내용:**
  - `app/api/app/v1/refresh-token/route.ts`: DB `academy_devices.module_code` 기준으로 `academy_modules` 조회, 응답에 `app_type`, `license_status`, `expires_at` 추가
  - `app/api/app/v1/license-check/route.ts`: DB `academy_devices.module_code` 기준으로 조회, 응답에 `app_type` 추가
  - `lib/server/hostAuth.ts` & `app/api/app/v1/wrong-answers/authHelper.ts`:
    - DB `academy_devices.module_code` 기준으로 해당 모듈 라이선스 검증
    - `amf` 기기인 경우 `inactive` / `suspended` 외에 `expired` 상태도 `403` 차단 (`hokmanote` 기존 동작 유지)

---

## 2. 추후 예정 (Backlog)

- [ ] **학원별 독립 원장·교사 로그인 ID 체계 전환 (`{아이디}@{slug}-academy.com`)** *(주말 작업 예정)*
  - 목적: 학원이 달라도 `admin`, `kim` 등 동일한 `login_id`를 충돌 없이 사용 가능하게 분리 (학원 `slug`는 변경하지 않는 운영 정책 전제)
  - 실사용 학원 `hokma`는 `{아이디}@hokma-academy.com`으로 기존 이메일과 동일해 무중단 유지 가능
  - DB 마이그레이션: `ams_teachers_unique_lower_login_id_idx` (전역 유니크) → `(academy_id, LOWER(TRIM(login_id)))` 학원 내 유니크 인덱스로 교체
  - 수정 대상 (6개 파일):
    - `lib/server/teacherLoginLookup.ts` (`academyId` 기준 중복 검사)
    - `app/api/master/create-academy/route.ts` (`${cleanUsername}@${cleanSlug}-academy.com`)
    - `app/api/app/v1/teachers/init-admin/route.ts` (`${cleanUsername}@${slug}-academy.com`)
    - `app/api/app/v1/teachers/route.ts` (학원 내 중복 검사)
    - `components/auth/LoginForm.tsx` (`${username}@${academy.slug}-academy.com`, 필요 시 구 `@hokma-academy.com` 1회 fallback)
    - *(마스터 포털 `useMasterDashboard.ts`는 `@hokma-academy.com` 유지)*
- [ ] **AMS ↔ AMF 배정 교재 Keep/완료 상태 연동**
  - 대상 API: `GET /api/app/v1/students/assigned-books`
  - 기존 `assignments` 응답은 유지하고 `assignments_detail` (`status`: `active` / `kept` / `completed`) 추가
  - `student_book_assignments_v3`(`bookcode`)와 `ams_students.book_courses`(`-keep`, `-done`) 간 `ams_textbooks` 매핑 연결
- [ ] **(선택) 같은 Mac 호크마노트 자동 감지 연동 검토**
  - 호크마노트 V3 로컬 인증 파일 경로·JSON 구조 확인 후, 같은 Mac일 때 AMF 코드 입력 생략 여부 검토

---

## 3. 최근 완료 내역 (참고)

- [x] **학생 모바일 PIN 초기화(`reset-pin`) 계정 미존재 자동 생성 및 FK 충돌 방지** (2026-12-21, `7e1a814` · `a454ae3`)
- [x] **`POST /api/app/v1/catalog/sync` 분할 전송(`mode: "upsert" | "prune"`) 지원** (2026-12-21, `57feddf`)
- [x] **AMF 전용 기기 인증·라이선스 분리 1·2·3단계 DB 반영 및 Production 배포** (2026-12-21, `a0cf809`)
- [x] **오답노트 전용(AMS 미사용) 학원의 AMS 로그인·대시보드·마스터 접속 차단** (2026-12-20, `2214ecd`)
- [x] **HokmaNote 기기 세션 자동 연장 / 수동 연장 선택 옵션** (2026-12-16, `085ddf7`)
