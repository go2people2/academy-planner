/**
 * 호크마노트 Private Broadcast 채널 RLS 격리 검증 스크립트 (운영 DB 쓰기 0건)
 *
 * 사용법 1 (실제 realtime-config API 호출 — 권장):
 *   QUIZ_TEST_BASE_URL=http://localhost:3000 \
 *   QUIZ_TEST_DEVICE_TOKEN=<호크마노트_device_token> \
 *   node scripts/test_quiz_realtime_private_channel.mjs
 *
 * 사용법 2 (.env.local의 SUPABASE_JWT_SECRET으로 직접 서명 테스트):
 *   QUIZ_TEST_ACADEMY_ID=<테스트할_학원_UUID> \
 *   node scripts/test_quiz_realtime_private_channel.mjs
 */

import fs from 'node:fs';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

function loadEnvLocal() {
  const env = {};
  if (!fs.existsSync('.env.local')) return env;
  const text = fs.readFileSync('.env.local', 'utf8');
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
  return env;
}

function mintLocalHs256Jwt(jwtSecret, academyId, deviceId) {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      role: 'authenticated',
      aud: 'authenticated',
      sub: deviceId,
      academy_id: academyId,
      device_id: deviceId,
      iat: nowSec,
      exp: nowSec + 300,
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', jwtSecret).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${sig}`;
}

function trySubscribePrivate(supabase, topic, onBroadcast, timeoutMs = 8000) {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve({ status: 'TIMEOUT', channel: null });
      }
    }, timeoutMs);

    const ch = supabase.channel(topic, { config: { private: true } });
    ch.on('broadcast', { event: 'new_quiz_request' }, (msg) => {
      if (onBroadcast) onBroadcast(msg);
    });
    ch.subscribe((status, err) => {
      if (settled) return;
      if (status === 'SUBSCRIBED' || status === 'CHANNEL_ERROR' || status === 'CLOSED' || status === 'TIMED_OUT') {
        settled = true;
        clearTimeout(timer);
        resolve({ status, error: err?.message || null, channel: ch });
      }
    });
  });
}

async function sendTestBroadcast(supabaseUrl, serviceKey, topic, requestId) {
  const res = await fetch(`${supabaseUrl.replace(/\/+$/, '')}/realtime/v1/api/broadcast`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
    },
    body: JSON.stringify({
      messages: [
        {
          topic,
          event: 'new_quiz_request',
          payload: { request_id: requestId },
          private: true,
        },
      ],
    }),
  });
  return { ok: res.ok, status: res.status };
}

async function main() {
  const envFile = loadEnvLocal();
  const baseUrl = (process.env.QUIZ_TEST_BASE_URL || '').replace(/\/+$/, '');
  const deviceToken = process.env.QUIZ_TEST_DEVICE_TOKEN || '';

  let supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || envFile.NEXT_PUBLIC_SUPABASE_URL || '';
  let anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || envFile.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  let jwt = '';
  let ownChannel = '';

  if (baseUrl && deviceToken) {
    console.log('[1] GET /api/app/v1/quiz-requests/realtime-config 호출 중...');
    const res = await fetch(`${baseUrl}/api/app/v1/quiz-requests/realtime-config`, {
      headers: { Authorization: `Bearer ${deviceToken}` },
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      throw new Error(`realtime-config 호출 실패 (${res.status}): ${json.error || 'unknown'}`);
    }
    if (!json.jwt) {
      throw new Error('서버 응답에 jwt가 없습니다. SUPABASE_JWT_SECRET 환경변수를 확인해 주세요.');
    }
    supabaseUrl = json.supabase_url;
    anonKey = json.anon_key;
    jwt = json.jwt;
    ownChannel = json.channel;
  } else {
    const academyId = process.env.QUIZ_TEST_ACADEMY_ID || '';
    const jwtSecret = process.env.SUPABASE_JWT_SECRET || envFile.SUPABASE_JWT_SECRET || '';
    if (!academyId || !jwtSecret) {
      console.error('필수 환경변수가 없습니다.');
      console.error('  모드 1: QUIZ_TEST_BASE_URL + QUIZ_TEST_DEVICE_TOKEN');
      console.error('  모드 2: QUIZ_TEST_ACADEMY_ID + SUPABASE_JWT_SECRET (.env.local)');
      process.exit(1);
    }
    jwt = mintLocalHs256Jwt(jwtSecret, academyId, '00000000-0000-0000-0000-000000000099');
    ownChannel = `quiz-requests:${academyId}`;
  }

  const otherChannel = 'quiz-requests:00000000-0000-0000-0000-000000000000';
  if (ownChannel === otherChannel) {
    throw new Error('테스트용 타 학원 채널과 자기 학원 채널이 동일합니다.');
  }

  const supabase = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 구독 전 반드시 단기 JWT로 Realtime 인증 설정
  await supabase.realtime.setAuth(jwt);

  const expectedPingId = `dry-run-ping-${Date.now()}`;
  let resolveSignal;
  const signalPromise = new Promise((resolve) => {
    resolveSignal = resolve;
  });

  console.log(`[2] 자기 학원 채널 구독 테스트 (${ownChannel})...`);
  const ownResult = await trySubscribePrivate(supabase, ownChannel, (msg) => {
    if (msg?.payload?.request_id === expectedPingId) {
      resolveSignal(msg.payload);
    }
  });
  console.log('    결과:', { status: ownResult.status, error: ownResult.error });

  console.log(`[3] 타 학원 채널 구독 차단 테스트 (${otherChannel})...`);
  const otherResult = await trySubscribePrivate(supabase, otherChannel);
  console.log('    결과:', { status: otherResult.status, error: otherResult.error });

  let signalOk = false;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || envFile.SUPABASE_SERVICE_ROLE_KEY || '';
  if (ownResult.status === 'SUBSCRIBED' && serviceKey) {
    console.log(`[4] Private Broadcast 신호 수신 테스트 (DB 쓰기 없음, id=${expectedPingId})...`);
    const sent = await sendTestBroadcast(supabaseUrl, serviceKey, ownChannel, expectedPingId);
    console.log('    발송 응답:', sent);
    const received = await Promise.race([
      signalPromise,
      new Promise((resolve) => setTimeout(() => resolve(null), 5000)),
    ]);
    signalOk = Boolean(received && received.request_id === expectedPingId);
    console.log('    수신 결과:', received || 'TIMEOUT');
  } else if (ownResult.status === 'SUBSCRIBED') {
    console.log('[4] SUPABASE_SERVICE_ROLE_KEY가 없어 Broadcast 수신 단계는 건너뜁니다.');
  }

  await supabase.removeAllChannels();

  const ownOk = ownResult.status === 'SUBSCRIBED';
  const otherBlocked = otherResult.status !== 'SUBSCRIBED';

  console.log('\n=== 검증 요약 (DB 쓰기 0건) ===');
  console.log(`- 자기 학원 채널 구독 허용: ${ownOk ? 'PASS' : 'FAIL'}`);
  console.log(`- 타 학원 채널 구독 차단:   ${otherBlocked ? 'PASS' : 'FAIL'}`);
  if (serviceKey) {
    console.log(`- Private Broadcast 수신:  ${signalOk ? 'PASS' : 'FAIL'}`);
  }

  const allPass = ownOk && otherBlocked && (!serviceKey || signalOk);
  process.exit(allPass ? 0 : 1);
}

main().catch((err) => {
  console.error('TEST_ERROR:', err.message);
  process.exit(1);
});
