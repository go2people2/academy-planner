import { NextRequest, NextResponse } from 'next/server';
import { ModuleStatus } from '@/types/modules';
import { validateLicenseUpdateInput } from '@/lib/server/hokmaLicenseService';
import { buildMasterModuleOverviews, supabaseAdmin, verifyMasterAuth } from '@/lib/server/masterModulesHelper';

// 1. 학원별 모듈 통합 현황 조회
export async function GET(req: NextRequest) {
  try {
    const authCheck = await verifyMasterAuth(req);
    if (!authCheck.authorized) {
      return NextResponse.json({ success: false, error: authCheck.error }, { status: authCheck.status });
    }

    const overviewList = await buildMasterModuleOverviews();
    return NextResponse.json({
      success: true,
      academies: overviewList,
    });
  } catch (err: any) {
    console.error('Failed to get module overview:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

// 2. 학원 모듈 상태 및 라이선스 수정 (PATCH)
export async function PATCH(req: NextRequest) {
  try {
    const authCheck = await verifyMasterAuth(req);
    if (!authCheck.authorized) {
      return NextResponse.json({ success: false, error: authCheck.error }, { status: authCheck.status });
    }

    const body = await req.json();
    const {
      academy_id,
      module_code,
      status,
      max_devices,
      license_status,
      license_expires_at,
      grace_period_days,
      auto_extend_session,
    } = body;

    if (!academy_id || !module_code || !status) {
      return NextResponse.json({ success: false, error: '필수 파라미터가 누락되었습니다.' }, { status: 400 });
    }

    if (!['ams', 'hokmanote', 'amf'].includes(module_code)) {
      return NextResponse.json({ success: false, error: '유효하지 않은 모듈 코드입니다.' }, { status: 400 });
    }

    const validStatuses: ModuleStatus[] = ['inactive', 'trial', 'pending_setup', 'active', 'grace', 'suspended'];
    if (!validStatuses.includes(status)) {
      return NextResponse.json({ success: false, error: '유효하지 않은 모듈 상태값입니다.' }, { status: 400 });
    }

    const upsertData: Record<string, any> = {
      academy_id,
      module_code,
      status,
      updated_at: new Date().toISOString(),
    };

    if (typeof max_devices === 'number' && max_devices > 0) {
      upsertData.max_devices = max_devices;
    }

    const isLicensedAppModule = module_code === 'hokmanote' || module_code === 'amf';

    if (module_code === 'hokmanote' && typeof auto_extend_session === 'boolean') {
      upsertData.auto_extend_session = auto_extend_session;
    }

    if (isLicensedAppModule && license_status !== undefined) {
      const validation = validateLicenseUpdateInput({
        license_status,
        license_expires_at,
        grace_period_days,
      });
      if (!validation.ok) {
        return NextResponse.json({ success: false, error: validation.error }, { status: 400 });
      }

      upsertData.license_status = validation.data.license_status;
      upsertData.license_expires_at = validation.data.license_expires_at;
      upsertData.grace_period_days = validation.data.grace_period_days;

      // 운영 상태(status)와 라이선스 정지(suspended) 일관성 유지
      if (status === 'suspended') {
        upsertData.license_status = 'suspended';
      } else if (validation.data.license_status === 'suspended') {
        upsertData.status = 'suspended';
      }
    } else if (isLicensedAppModule && status === 'suspended') {
      upsertData.license_status = 'suspended';
    }

    const { error: upsertErr } = await supabaseAdmin
      .from('academy_modules')
      .upsert(upsertData, { onConflict: 'academy_id,module_code' });

    if (upsertErr) {
      console.error('Module upsert error:', upsertErr);
      return NextResponse.json({ success: false, error: `모듈 상태 저장 실패: ${upsertErr.message}` }, { status: 500 });
    }

    return NextResponse.json({ success: true, message: '모듈 상태가 성공적으로 변경되었습니다.' });
  } catch (err: any) {
    console.error('Failed to update module:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
