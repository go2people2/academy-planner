import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';
import { buildSignedLicenseResponse, formatUtcIsoSeconds } from '@/lib/server/hokmaLicenseService';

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

// 💡 디바이스 토큰 검증 헬퍼
function verifyDeviceToken(token: string): { valid: boolean; payload?: any } {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return { valid: false };
    const [header, body, signature] = parts;
    const secret = process.env.SUPABASE_SERVICE_ROLE_KEY || 'hokma-secret-key';
    const expectedSignature = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
    if (signature !== expectedSignature) return { valid: false };

    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    const now = Math.floor(Date.now() / 1000);
    if (payload.exp && payload.exp < now) {
      return { valid: false }; // 만료됨
    }
    return { valid: true, payload };
  } catch {
    return { valid: false };
  }
}

export async function GET(req: NextRequest) {
  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ success: false, error: '인증 토큰이 누락되었습니다.' }, { status: 401 });
    }

    const token = authHeader.substring(7);
    const tokenCheck = verifyDeviceToken(token);
    if (!tokenCheck.valid || !tokenCheck.payload) {
      return NextResponse.json({ success: false, error: '유효하지 않거나 만료된 토큰입니다.' }, { status: 401 });
    }

    const { device_id, academy_id } = tokenCheck.payload;

    // 1. 기기 상태 검증 및 DB 기반 module_code 판정
    const { data: device, error: devErr } = await supabaseAdmin
      .from('academy_devices')
      .select('id, module_code, status, revoked_at')
      .eq('id', device_id)
      .maybeSingle();

    if (devErr || !device || device.status === 'revoked') {
      return NextResponse.json(
        {
          success: false,
          error_code: 'DEVICE_REVOKED',
          message: '해당 기기의 등록이 해제되었습니다. 관리자에게 새 설치 코드를 요청하세요.',
        },
        { status: 401 }
      );
    }

    const deviceModuleCode: 'hokmanote' | 'amf' = device.module_code === 'amf' ? 'amf' : 'hokmanote';

    // 2. 모듈 라이선스 상태 조회 및 서명 토큰 발급 (만료/정지 상태도 HTTP 200 반환)
    const { data: mod } = await supabaseAdmin
      .from('academy_modules')
      .select('status, license_status, license_expires_at, grace_period_days')
      .eq('academy_id', academy_id)
      .eq('module_code', deviceModuleCode)
      .maybeSingle();

    const nowMs = Date.now();
    const licenseInfo = buildSignedLicenseResponse({
      academyId: academy_id,
      deviceId: device_id,
      modRow: mod || (deviceModuleCode === 'amf' ? { status: 'inactive' } : mod),
      nowMs,
    });

    // 3. 마지막 접속 시각 (last_seen_at) 갱신
    await supabaseAdmin
      .from('academy_devices')
      .update({ last_seen_at: new Date(nowMs).toISOString() })
      .eq('id', device_id);

    return NextResponse.json({
      success: true,
      app_type: deviceModuleCode,
      status: licenseInfo.status,
      grace_period_days: licenseInfo.grace_period_days,
      server_time: formatUtcIsoSeconds(new Date(nowMs)),
      license: licenseInfo,
    });
  } catch (err: any) {
    console.error('License check exception:', err);
    return NextResponse.json({ success: false, error: '라이선스 확인 중 오류가 발생했습니다.' }, { status: 500 });
  }
}
