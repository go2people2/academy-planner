# 퀴즈 Realtime 단기 JWT 서명 참고 메모 (HS256 → ES256 전환 시)

## 현재 파일럿 상태 (2026-12-04)
- Supabase 프로젝트의 현재 서명 키는 `ECC (P-256)`이고, `HS256 shared secret`은 이전 키(`previously used`)로 아직 인정되는 상태입니다.
- 파일럿 1단계에서는 `SUPABASE_JWT_SECRET` 기반 **HS256** 단기 JWT(15분 유효)를 그대로 사용합니다.
- **주의**: 대시보드에서 legacy HS256 키를 **revoke**하면 `GET /api/app/v1/quiz-requests/realtime-config`가 발급하는 토큰이 Realtime에서 거부됩니다.

## 추후 ES256(ECC P-256) Import 방식으로 전환할 때 수정할 위치
1. **환경변수 추가 (Vercel 및 `.env.local`)**
   - `SUPABASE_JWT_PRIVATE_KEY`: Supabase에 import한 ECC P-256 개인키 (PEM)
   - `SUPABASE_JWT_KID`: Supabase JWT Signing Keys에 표시되는 해당 키의 `kid`
2. **코드 수정 위치 (단 1곳)**
   - `lib/server/quizRequestsHelper.ts`의 `mintRealtimeBroadcastJwt()` 함수:
     - JWT Header를 `{ alg: 'ES256', typ: 'JWT', kid: process.env.SUPABASE_JWT_KID }`로 변경
     - `crypto.createHmac('sha256', ...)` 대신 `crypto.sign('sha256', Buffer.from(`${header}.${payload}`), { key: privateKey, dsaEncoding: 'ieee-p1363' })`로 서명
3. **테스트 스크립트**
   - `scripts/test_quiz_realtime_private_channel.mjs`에서 모드 1(`realtime-config` API 호출)은 수정 없이 그대로 사용 가능
