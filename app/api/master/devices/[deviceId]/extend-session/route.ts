import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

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

// 마스터 권한 검증 헬퍼
async function verifyMasterAuth(req: NextRequest) {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { authorized: false, error: '인증 토큰이 누락되었습니다.', status: 401 };
  }
  const token = authHeader.substring(7);
  const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(token);
  if (authError || !user) {
    return { authorized: false, error: '유효하지 않은 세션입니다.', status: 401 };
  }

  const { data: teacher } = await supabaseAdmin
    .from('ams_teachers')
    .select('role')
    .eq('user_id', user.id)
    .maybeSingle();

  const isMaster = user.app_metadata?.role === 'master' || teacher?.role === 'master';
  if (!isMaster) {
    return { authorized: false, error: '마스터 권한이 필요합니다.', status: 403 };
  }
  return { authorized: true, user };
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ deviceId: string }> }
) {
  try {
    // 1. 마스터 권한 검증
    const authCheck = await verifyMasterAuth(req);
    if (!authCheck.authorized) {
      return NextResponse.json({ success: false, error: authCheck.error }, { status: authCheck.status });
    }

    const { deviceId } = await context.params;
    if (!deviceId) {
      return NextResponse.json({ success: false, error: 'deviceId가 누락되었습니다.' }, { status: 400 });
    }

    const body = await req.json();
    const { session_id, expected_expires_at, reason = '관리자 30일 기간 연장' } = body;

    if (!session_id || !expected_expires_at) {
      return NextResponse.json(
        { success: false, error: 'session_id 및 expected_expires_at(기준 만료일)이 필수입니다.' },
        { status: 400 }
      );
    }

    // 2. 기기 상태 검증 (차단된 기기 연장 거부)
    const { data: device, error: devErr } = await supabaseAdmin
      .from('academy_devices')
      .select('id, academy_id, status, revoked_at')
      .eq('id', deviceId)
      .maybeSingle();

    if (devErr || !device) {
      return NextResponse.json({ success: false, error: '기기를 찾을 수 없습니다.' }, { status: 404 });
    }

    if (device.status === 'revoked' || device.revoked_at !== null) {
      return NextResponse.json({ success: false, error: '차단(해제)된 기기는 연장할 수 없습니다.' }, { status: 403 });
    }

    // 3. 모듈 이용 권한 검증 (active 또는 trial만 허용, 행 없음/NULL/기타 상태 거부)
    const { data: mod, error: modErr } = await supabaseAdmin
      .from('academy_modules')
      .select('status')
      .eq('academy_id', device.academy_id)
      .eq('module_code', 'hokmanote')
      .maybeSingle();

    if (modErr || !mod || !mod.status || !['active', 'trial'].includes(mod.status)) {
      return NextResponse.json(
        { success: false, error: '해당 학원의 오답노트 모듈 이용 권한이 활성(active/trial) 상태가 아닙니다.' },
        { status: 403 }
      );
    }

    // 4. 활성 세션 조회 및 식별 검증
    const { data: activeSessions, error: sessListErr } = await supabaseAdmin
      .from('device_sessions')
      .select('id, expires_at, revoked_at')
      .eq('device_id', deviceId)
      .is('revoked_at', null);

    if (sessListErr || !activeSessions || activeSessions.length === 0) {
      return NextResponse.json({ success: false, error: '연장 대상 세션을 찾을 수 없습니다.' }, { status: 404 });
    }

    // 💡 안전장치: 한 기기에 미폐기 세션이 여러 개 있으면 임의 선택 금지 (확인 필요로 차단)
    if (activeSessions.length > 1) {
      return NextResponse.json(
        {
          success: false,
          error_code: 'AMBIGUOUS_SESSIONS',
          error: '해당 기기에 미폐기 세션이 여러 개 존재하여 대상을 특정할 수 없습니다. DB 상태 확인이 필요합니다.',
        },
        { status: 409 }
      );
    }

    const currentSession = activeSessions[0];
    if (currentSession.id !== session_id) {
      return NextResponse.json(
        {
          success: false,
          error_code: 'SESSION_MISMATCH',
          error: '요청한 session_id가 기기의 활성 세션과 일치하지 않습니다.',
        },
        { status: 409 }
      );
    }

    const executorEmail = authCheck.user?.email || 'master';

    // 5. 단일 트랜잭션 원자적 연장 처리 (RPC 필수 실행)
    // 💡 안전 원칙: 신규 만료일은 DB 내부에서 GREATEST(expires_at, now()) + 30 days로 원자적 계산됩니다.
    // RPC 없이 세션을 먼저 변경하고 나중에 원복하는 fallback 경로는 일체 배제하며,
    // 반드시 DB RPC(rpc_admin_extend_device_session)를 통한 단일 트랜잭션으로만 감사 기록과 연장을 원자적으로 처리합니다.
    // DB 설정(RPC/감사 테이블)이 되어 있지 않으면 기기 세션 데이터를 절대 수정하지 않고 즉시 거부합니다.
    const { data: rpcData, error: rpcErr } = await supabaseAdmin.rpc('rpc_admin_extend_device_session', {
      p_session_id: session_id,
      p_device_id: deviceId,
      p_expected_expires_at: expected_expires_at,
      p_executed_by: executorEmail,
      p_reason: reason,
    });

    if (rpcErr) {
      console.warn('Extension RPC call failed (DB setup required):', rpcErr);
      return NextResponse.json(
        {
          success: false,
          error_code: 'EXTENSION_NOT_CONFIGURED',
          error: '기기 인증 연장 기능에 필요한 DB 설정(감사 테이블 및 RPC)이 아직 적용되지 않았습니다. 관리자에게 문의해 주세요.',
        },
        { status: 503 }
      );
    }

    const res = typeof rpcData === 'string' ? JSON.parse(rpcData) : rpcData;

    if (!res || !res.success) {
      if (res?.error_code === 'SESSION_ALREADY_EXTENDED') {
        return NextResponse.json(
          {
            success: false,
            error_code: 'SESSION_ALREADY_EXTENDED',
            error: '만료일이 이미 변경되었습니다. 최신 정보를 다시 조회해 주세요.',
            current_expires_at: res.current_expires_at,
          },
          { status: 409 }
        );
      }
      return NextResponse.json(
        { success: false, error: res?.message || '세션 연장에 실패했습니다.' },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      message: '기기 세션이 30일 성공적으로 연장되었습니다.',
      session_id,
      device_id: deviceId,
      old_expires_at: res.old_expires_at || currentSession.expires_at,
      new_expires_at: res.new_expires_at,
    });
  } catch (err: any) {
    console.error('Extend session exception:', err);
    return NextResponse.json({ success: false, error: err.message || '세션 연장 처리 중 오류가 발생했습니다.' }, { status: 500 });
  }
}
