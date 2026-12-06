/**
 * HokmaNote Ed25519 서명 라이선스 발급·검증 및 API 격리 통합 테스트
 *
 * 사전 조건:
 *   npm run build (실제 빌드된 .next/server/app/api/... 라우트 핸들러 직접 로드)
 *
 * 실행:
 *   node scripts/test_hokma_license_signing.js
 */

const assert = require('assert');
const crypto = require('crypto');
const path = require('path');
const { AsyncLocalStorage } = require('node:async_hooks');

globalThis.AsyncLocalStorage = AsyncLocalStorage;

const SECRET = 'test-service-role-key-32-chars-!!';
process.env.SUPABASE_SERVICE_ROLE_KEY = SECRET;
process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://mock-project.supabase.co';

// 테스트 전용 일회성 Ed25519 키 쌍 생성 (환경변수로만 주입)
const { publicKey: TEST_PUB_PEM, privateKey: TEST_PRIV_PEM } = crypto.generateKeyPairSync('ed25519', {
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
process.env.HOKMANOTE_LICENSE_PRIVATE_KEY = TEST_PRIV_PEM.trim().replace(/\n/g, '\\n');

function createDeviceAccessToken(payload) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

function verifyEd25519Jwt(token, publicKeyPem) {
  const parts = token.split('.');
  assert.strictEqual(parts.length, 3, 'JWT 3파트 형식이어야 합니다.');
  const [hB64, pB64, sB64] = parts;
  const header = JSON.parse(Buffer.from(hB64, 'base64url').toString('utf8'));
  assert.strictEqual(header.alg, 'EdDSA', 'JWT alg는 EdDSA여야 합니다.');
  const ok = crypto.verify(
    null,
    Buffer.from(`${hB64}.${pB64}`, 'utf8'),
    crypto.createPublicKey(publicKeyPem),
    Buffer.from(sB64, 'base64url')
  );
  if (!ok) return { valid: false };
  return { valid: true, payload: JSON.parse(Buffer.from(pB64, 'base64url').toString('utf8')) };
}

const rawCode = 'HN-ABCD-EFGH-JKLM-NPQR';
const codeHash = crypto.createHash('sha256').update(rawCode + SECRET).digest('hex');
const refreshToken = 'rt_' + 'a'.repeat(64);
const refreshHash = crypto.createHash('sha256').update(refreshToken).digest('hex');

const mockDb = {
  academies: [
    { id: 'aca-trial', academy_name: '체험학원', slug: 'trial-aca' },
    { id: 'aca-expired', academy_name: '만료학원', slug: 'exp-aca' },
    { id: 'aca-suspended', academy_name: '정지학원', slug: 'susp-aca' },
    { id: 'aca-unlimited', academy_name: '무기한정식학원', slug: 'unlim-aca' },
  ],
  modules: [
    {
      academy_id: 'aca-trial',
      module_code: 'hokmanote',
      status: 'active',
      license_status: 'trial',
      license_expires_at: '2027-06-30T14:59:59Z',
      grace_period_days: 7,
      max_devices: 1,
    },
    {
      academy_id: 'aca-expired',
      module_code: 'hokmanote',
      status: 'active',
      license_status: 'trial',
      license_expires_at: '2020-01-01T00:00:00Z', // 과거 시각 -> 자동 expired 계산 검증
      grace_period_days: 7,
      max_devices: 1,
    },
    {
      academy_id: 'aca-suspended',
      module_code: 'hokmanote',
      status: 'suspended',
      license_status: 'suspended',
      license_expires_at: null,
      grace_period_days: 7,
      max_devices: 1,
    },
    {
      academy_id: 'aca-unlimited',
      module_code: 'hokmanote',
      status: 'active',
      license_status: 'active',
      license_expires_at: null, // active + null(무기한)
      grace_period_days: 14,
      max_devices: 1,
    },
  ],
  devices: [
    { id: 'dev-trial', academy_id: 'aca-trial', status: 'active', revoked_at: null, last_seen_at: null },
    { id: 'dev-expired', academy_id: 'aca-expired', status: 'active', revoked_at: null, last_seen_at: null },
    { id: 'dev-suspended', academy_id: 'aca-suspended', status: 'active', revoked_at: null, last_seen_at: null },
    { id: 'dev-unlimited', academy_id: 'aca-unlimited', status: 'active', revoked_at: null, last_seen_at: null },
    { id: 'dev-revoked', academy_id: 'aca-trial', status: 'revoked', revoked_at: '2026-01-01T00:00:00Z', last_seen_at: null },
  ],
  sessions: [
    {
      id: 'sess-susp',
      device_id: 'dev-suspended',
      refresh_token_hash: refreshHash,
      expires_at: new Date(Date.now() + 30 * 86400_000).toISOString(),
      revoked_at: null,
      last_used_at: new Date().toISOString(),
    },
  ],
};

globalThis.fetch = async (url, options = {}) => {
  const urlObj = new URL(String(url));
  const pathname = urlObj.pathname;
  const method = (options.method || 'GET').toUpperCase();
  const sp = urlObj.searchParams;
  const jsonResponse = (data, status = 200) =>
    new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

  // Master auth stub
  if (pathname.includes('/auth/v1/user')) {
    return jsonResponse({ id: 'master-uid', email: 'master@hokma.test', app_metadata: { role: 'master' } });
  }

  // RPC activate stub
  if (pathname.includes('/rest/v1/rpc/rpc_activate_device_with_code')) {
    const body = JSON.parse(options.body || '{}');
    if (body.p_code_hash === codeHash) {
      return jsonResponse([
        {
          success: true,
          error_code: null,
          academy_id: 'aca-trial',
          academy_name: '체험학원',
          slug: 'trial-aca',
          device_id: 'dev-trial',
        },
      ]);
    }
    return jsonResponse([{ success: false, error_code: 'INVALID_CODE' }]);
  }

  if (pathname.includes('/rest/v1/ams_teachers')) {
    return jsonResponse([{ role: 'master' }]);
  }

  if (pathname.includes('/rest/v1/ams_academies')) {
    const id = sp.get('id')?.replace(/^eq\./, '');
    const found = mockDb.academies.find((a) => a.id === id);
    return jsonResponse(found ? [found] : []);
  }

  if (pathname.includes('/rest/v1/academy_devices')) {
    const id = sp.get('id')?.replace(/^eq\./, '');
    const found = mockDb.devices.find((d) => d.id === id);
    if (method === 'PATCH' && found) {
      const body = JSON.parse(options.body || '{}');
      Object.assign(found, body);
      return jsonResponse([found]);
    }
    return jsonResponse(found ? [found] : []);
  }

  if (pathname.includes('/rest/v1/device_sessions')) {
    const devId = sp.get('device_id')?.replace(/^eq\./, '');
    const hash = sp.get('refresh_token_hash')?.replace(/^eq\./, '');
    const sessId = sp.get('id')?.replace(/^eq\./, '');
    if (method === 'PATCH') {
      const found = mockDb.sessions.find((s) => s.id === sessId);
      if (found) Object.assign(found, JSON.parse(options.body || '{}'));
      return jsonResponse(found ? [found] : []);
    }
    const found = mockDb.sessions.find((s) => s.device_id === devId && s.refresh_token_hash === hash);
    return jsonResponse(found ? [found] : []);
  }

  if (pathname.includes('/rest/v1/academy_modules')) {
    if (method === 'POST') {
      const body = JSON.parse(options.body || '{}');
      const idx = mockDb.modules.findIndex(
        (m) => m.academy_id === body.academy_id && m.module_code === body.module_code
      );
      if (idx >= 0) mockDb.modules[idx] = { ...mockDb.modules[idx], ...body };
      else mockDb.modules.push(body);
      return jsonResponse([body], 201);
    }
    const acaId = sp.get('academy_id')?.replace(/^eq\./, '');
    const modCode = sp.get('module_code')?.replace(/^eq\./, '');
    const found = mockDb.modules.find((m) => m.academy_id === acaId && m.module_code === modCode);
    return jsonResponse(found ? [found] : []);
  }

  return jsonResponse([]);
};

const rootDir = path.resolve(__dirname, '..');
const activateMod = require(path.join(rootDir, '.next/server/app/api/app/v1/activate/route.js'));
const licenseCheckMod = require(path.join(rootDir, '.next/server/app/api/app/v1/license-check/route.js'));
const refreshTokenMod = require(path.join(rootDir, '.next/server/app/api/app/v1/refresh-token/route.js'));
const studentsMod = require(path.join(rootDir, '.next/server/app/api/app/v1/students/route.js'));
const wrongAnswersIdMod = require(path.join(rootDir, '.next/server/app/api/app/v1/wrong-answers/[id]/route.js'));
const masterModulesMod = require(path.join(rootDir, '.next/server/app/api/master/modules/route.js'));

const activatePOST = activateMod.routeModule.userland.POST;
const licenseCheckGET = licenseCheckMod.routeModule.userland.GET;
const refreshTokenPOST = refreshTokenMod.routeModule.userland.POST;
const studentsGET = studentsMod.routeModule.userland.GET;
const wrongAnswersPATCH = wrongAnswersIdMod.routeModule.userland.PATCH;
const masterModulesPATCH = masterModulesMod.routeModule.userland.PATCH;

function makeReq(url, { method = 'GET', token = null, body = null } = {}) {
  const headers = new Map();
  if (token) headers.set('authorization', `Bearer ${token}`);
  if (body) headers.set('content-type', 'application/json');
  return {
    method,
    url,
    headers: { get: (k) => headers.get(k.toLowerCase()) || null },
    json: async () => body,
  };
}

async function runTests() {
  console.log('🧪 HokmaNote Ed25519 라이선스 서명 및 API 통합 테스트 시작...\n');

  // 1. POST /api/app/v1/activate -> config.license.signed_token 발급 및 공개키 검증
  const actRes = await activatePOST(
    makeReq('http://localhost:3000/api/app/v1/activate', {
      method: 'POST',
      body: { code: rawCode, device_uuid: 'MAC-UUID-TRIAL', device_name: '원장실 Mac' },
    })
  );
  assert.strictEqual(actRes.status, 200);
  const actJson = await actRes.json();
  assert.strictEqual(actJson.success, true);
  assert.strictEqual(actJson.config.license.status, 'trial');
  assert.strictEqual(actJson.config.license.expires_at, '2027-06-30T14:59:59Z');
  assert.strictEqual(actJson.config.license.grace_period_days, 7);
  assert.ok(actJson.config.license.offline_cache_until, '하위 호환 필드 offline_cache_until 유지 확인');
  const verifiedAct = verifyEd25519Jwt(actJson.config.license.signed_token, TEST_PUB_PEM);
  assert.strictEqual(verifiedAct.valid, true);
  assert.strictEqual(verifiedAct.payload.academy_id, 'aca-trial');
  assert.strictEqual(verifiedAct.payload.device_id, 'dev-trial');
  assert.strictEqual(verifiedAct.payload.status, 'trial');
  assert.strictEqual(typeof verifiedAct.payload.iat, 'number');
  console.log('✅ 1. activate: signed_token(EdDSA) 발급 및 공개키 검증 통과');

  // 2. 변조 토큰(로컬 license.json / JWT payload 수동 변조) 거부 검증
  const [h, p, s] = actJson.config.license.signed_token.split('.');
  const forgedPayload = Buffer.from(
    JSON.stringify({ ...verifiedAct.payload, status: 'active', expires_at: '2099-12-31T23:59:59Z' })
  ).toString('base64url');
  const tamperedToken = `${h}.${forgedPayload}.${s}`;
  assert.strictEqual(verifyEd25519Jwt(tamperedToken, TEST_PUB_PEM).valid, false);
  console.log('✅ 2. 변조 토큰: Payload 임의 수정 시 공개키 서명 검증 거부 확인');

  // 3. GET /api/app/v1/license-check -> 만료일 경과한 trial/active 자동 expired 계산 (HTTP 200)
  const expToken = createDeviceAccessToken({
    device_id: 'dev-expired',
    academy_id: 'aca-expired',
    slug: 'exp-aca',
    exp: Math.floor(Date.now() / 1000) + 3600,
  });
  const expRes = await licenseCheckGET(
    makeReq('http://localhost:3000/api/app/v1/license-check', { token: expToken })
  );
  assert.strictEqual(expRes.status, 200);
  const expJson = await expRes.json();
  assert.strictEqual(expJson.license.status, 'expired');
  assert.strictEqual(expJson.status, 'expired');
  assert.strictEqual(verifyEd25519Jwt(expJson.license.signed_token, TEST_PUB_PEM).payload.status, 'expired');
  console.log('✅ 3. license-check: 만료일 경과 시 HTTP 200 + 자동 expired 서명 토큰 반환 확인');

  // 4. active + expires_at: null (무기한) 정상 처리 확인
  const unlimToken = createDeviceAccessToken({
    device_id: 'dev-unlimited',
    academy_id: 'aca-unlimited',
    slug: 'unlim-aca',
    exp: Math.floor(Date.now() / 1000) + 3600,
  });
  const unlimRes = await licenseCheckGET(
    makeReq('http://localhost:3000/api/app/v1/license-check', { token: unlimToken })
  );
  assert.strictEqual(unlimRes.status, 200);
  const unlimJson = await unlimRes.json();
  assert.strictEqual(unlimJson.license.status, 'active');
  assert.strictEqual(unlimJson.license.expires_at, null);
  assert.strictEqual(unlimJson.license.grace_period_days, 14);
  console.log('✅ 4. license-check: active + expires_at=null(무기한) 정상 처리 확인');

  // 5. suspended 상태에서 refresh-token 통과 + license-check HTTP 200 + 데이터 API 403 차단 확인
  const refRes = await refreshTokenPOST(
    makeReq('http://localhost:3000/api/app/v1/refresh-token', {
      method: 'POST',
      body: { device_id: 'dev-suspended', refresh_token: refreshToken },
    })
  );
  assert.strictEqual(refRes.status, 200, 'suspended 상태라도 기기/세션이 유효하면 refresh-token 통과해야 함');
  const refJson = await refRes.json();
  assert.ok(refJson.access_token);

  const suspLicRes = await licenseCheckGET(
    makeReq('http://localhost:3000/api/app/v1/license-check', { token: refJson.access_token })
  );
  assert.strictEqual(suspLicRes.status, 200);
  const suspLicJson = await suspLicRes.json();
  assert.strictEqual(suspLicJson.license.status, 'suspended');
  assert.strictEqual(verifyEd25519Jwt(suspLicJson.license.signed_token, TEST_PUB_PEM).payload.status, 'suspended');

  const studentsRes = await studentsGET(
    makeReq('http://localhost:3000/api/app/v1/students', { token: refJson.access_token })
  );
  assert.strictEqual(studentsRes.status, 403, 'hostAuth 기반 데이터 API는 suspended 시 403 반환해야 함');

  const waRes = await wrongAnswersPATCH(
    makeReq('http://localhost:3000/api/app/v1/wrong-answers/sub-1', { method: 'PATCH', token: refJson.access_token }),
    { params: Promise.resolve({ id: 'sub-1' }) }
  );
  assert.strictEqual(waRes.status, 403, 'wrong-answers authHelper 기반 API는 suspended 시 403 반환해야 함');
  console.log('✅ 5. suspended: refresh-token(200) -> license-check(200 signed suspended) -> 데이터 API(403 차단) 확인');

  // 6. revoked 기기는 license-check에서 401 반환 확인
  const revokedToken = createDeviceAccessToken({
    device_id: 'dev-revoked',
    academy_id: 'aca-trial',
    slug: 'trial-aca',
    exp: Math.floor(Date.now() / 1000) + 3600,
  });
  const revRes = await licenseCheckGET(
    makeReq('http://localhost:3000/api/app/v1/license-check', { token: revokedToken })
  );
  assert.strictEqual(revRes.status, 401);
  console.log('✅ 6. revoked 기기: license-check 401 DEVICE_REVOKED 차단 확인');

  // 7. Master PATCH 규칙: trial + null 만료일 거부(400), active + null 만료일 허용(200)
  const trialNullRes = await masterModulesPATCH(
    makeReq('http://localhost:3000/api/master/modules', {
      method: 'PATCH',
      token: 'master-jwt',
      body: {
        academy_id: 'aca-trial',
        module_code: 'hokmanote',
        status: 'active',
        license_status: 'trial',
        license_expires_at: null,
        grace_period_days: 7,
      },
    })
  );
  assert.strictEqual(trialNullRes.status, 400, 'trial + expires_at=null 저장은 거부되어야 함');

  const activeNullRes = await masterModulesPATCH(
    makeReq('http://localhost:3000/api/master/modules', {
      method: 'PATCH',
      token: 'master-jwt',
      body: {
        academy_id: 'aca-unlimited',
        module_code: 'hokmanote',
        status: 'active',
        license_status: 'active',
        license_expires_at: null,
        grace_period_days: 7,
      },
    })
  );
  assert.strictEqual(activeNullRes.status, 200, 'active + expires_at=null 저장은 허용되어야 함');
  console.log('✅ 7. Master PATCH 규칙: trial+null(400 거부) / active+null(200 허용) 확인');

  console.log('\n📋 [테스트용 license-check 응답 예시]');
  console.log(JSON.stringify(expJson, null, 2));
  console.log('\n🎉 모든 Ed25519 라이선스 테스트를 통과했습니다!');
}

runTests().catch((err) => {
  console.error('❌ 테스트 실패:', err);
  process.exit(1);
});
