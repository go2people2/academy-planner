import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';
import { resolveEffectiveLicenseState, type AcademyModuleLicenseRow } from '@/lib/server/hokmaLicenseService';

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL || '',
  process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  }
);

function generateDeviceToken(payload: { device_id: string; academy_id: string; slug: string }): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const body = Buffer.from(JSON.stringify({
    ...payload,
    iat: now,
    exp: now + 3600, // 1시간 유효
  })).toString('base64url');
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY || 'hokma-secret-key';
  const signature = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${signature}`;
}

function shouldAutoExtendSession(
  modRow: (AcademyModuleLicenseRow & { auto_extend_session?: boolean | null }) | null | undefined,
  nowMs: number
): boolean {
  if (!modRow || modRow.auto_extend_session !== true) return false;
  if (modRow.status && !['active', 'trial'].includes(modRow.status)) return false;

  const resolved = resolveEffectiveLicenseState(modRow, nowMs);
  if (resolved.status === 'suspended' || resolved.status === 'expired') return false;

  return true;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { device_id, refresh_token } = body;

    if (!device_id || !refresh_token) {
      return NextResponse.json({ success: false, error: 'device_id 및 refresh_token이 필요합니다.' }, { status: 400 });
    }

    const tokenHash = crypto.createHash('sha256').update(refresh_token).digest('hex');

    // 1. 세션 유효성 검증
    const { data: session, error: sessErr } = await supabaseAdmin
      .from('device_sessions')
      .select('id, expires_at, revoked_at')
      .eq('device_id', device_id)
      .eq('refresh_token_hash', tokenHash)
      .maybeSingle();

    if (sessErr || !session || session.revoked_at !== null) {
      return NextResponse.json(
        { success: false, error_code: 'SESSION_INVALID', message: '유효하지 않거나 폐기된 세션입니다.' },
        { status: 401 }
      );
    }

    const now = Date.now();

    // 만료 경계: expires_at <= 현재 시각이면 만료로 일관되게 처리 (30일 최초 만료 정책 유지)
    if (new Date(session.expires_at).getTime() <= now) {
      return NextResponse.json(
        { success: false, error_code: 'SESSION_EXPIRED', message: '세션이 만료되었습니다. 새 설치 코드로 재인증해 주세요.' },
        { status: 401 }
      );
    }

    // 2. 기기 상태 검증 (차단 기기 방어 및 DB 기반 module_code 판정)
    const { data: device, error: devErr } = await supabaseAdmin
      .from('academy_devices')
      .select('id, academy_id, module_code, status')
      .eq('id', device_id)
      .maybeSingle();

    if (devErr || !device || device.status === 'revoked') {
      return NextResponse.json(
        { success: false, error_code: 'DEVICE_REVOKED', message: '기기 등록이 해제되었습니다.' },
        { status: 401 }
      );
    }

    const deviceModuleCode: 'hokmanote' | 'amf' = device.module_code === 'amf' ? 'amf' : 'hokmanote';

    // 3. 모듈 상태 조회 (DB device.module_code 기준)
    //    정지/만료 상태여도 기기·세션이 유효하면 access_token을 갱신해 license-check 및
    //    refresh 응답에서 최신 license_status를 수신할 수 있도록 허용.
    //    실제 데이터 API 접근은 hostAuth / authHelper에서 403으로 차단됨.
    const { data: targetModule } = await supabaseAdmin
      .from('academy_modules')
      .select('status, license_status, license_expires_at, grace_period_days, auto_extend_session')
      .eq('academy_id', device.academy_id)
      .eq('module_code', deviceModuleCode)
      .maybeSingle();

    const resolvedLicense = resolveEffectiveLicenseState(
      targetModule || { status: deviceModuleCode === 'amf' ? 'inactive' : 'active' },
      now
    );

    // 4. 학원 정보 조회
    const { data: academy } = await supabaseAdmin
      .from('ams_academies')
      .select('slug')
      .eq('id', device.academy_id)
      .single();

    // 5. last_used_at 갱신 및 조건부 세션 자동 연장 (hokmanote auto_extend_session = true 이고 정상 라이선스일 때만 +30일)
    const nowIso = new Date(now).toISOString();
    const sessionUpdate: { last_used_at: string; expires_at?: string } = {
      last_used_at: nowIso,
    };
    if (deviceModuleCode === 'hokmanote' && shouldAutoExtendSession(targetModule, now)) {
      sessionUpdate.expires_at = new Date(now + 30 * 24 * 60 * 60 * 1000).toISOString();
    }

    const { error: updateErr } = await supabaseAdmin
      .from('device_sessions')
      .update(sessionUpdate)
      .eq('id', session.id)
      .is('revoked_at', null);

    if (updateErr) {
      return NextResponse.json(
        { success: false, error_code: 'SESSION_INVALID', message: '세션 갱신에 실패했습니다.' },
        { status: 401 }
      );
    }

    // 6. 새 Access Token 발급 (1시간 유효, refresh token은 비회전 유지)
    const newAccessToken = generateDeviceToken({
      device_id: device.id,
      academy_id: device.academy_id,
      slug: academy?.slug || '',
    });

    return NextResponse.json({
      success: true,
      access_token: newAccessToken,
      expires_in: 3600,
      app_type: deviceModuleCode,
      license_status: resolvedLicense.status,
      expires_at: resolvedLicense.expires_at,
    });
  } catch (err: any) {
    console.error('Refresh token exception:', err);
    return NextResponse.json({ success: false, error: '토큰 갱신 중 오류가 발생했습니다.' }, { status: 500 });
  }
}
