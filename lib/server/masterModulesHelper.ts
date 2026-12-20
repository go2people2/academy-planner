import { NextRequest } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { ModuleStatus } from '@/types/modules';
import { resolveEffectiveLicenseState } from './hokmaLicenseService';

export const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL || '',
  process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  }
);

/**
 * 마스터 권한 검증 헬퍼
 */
export async function verifyMasterAuth(req: NextRequest) {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { authorized: false as const, error: '인증 토큰이 누락되었습니다.', status: 401 };
  }
  const token = authHeader.substring(7);
  const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(token);
  if (authError || !user) {
    return { authorized: false as const, error: '유효하지 않은 세션입니다.', status: 401 };
  }

  const { data: teacher } = await supabaseAdmin
    .from('ams_teachers')
    .select('role')
    .eq('user_id', user.id)
    .maybeSingle();

  const isMaster = user.app_metadata?.role === 'master' || teacher?.role === 'master';
  if (!isMaster) {
    return { authorized: false as const, error: '마스터 권한이 필요합니다.', status: 403 };
  }
  return { authorized: true as const, user };
}

function formatActivityDisplay(latestTimestamp: string | undefined, latestSource: 'AMS' | 'HokmaNote' | 'none', slug: string): string {
  if (!latestTimestamp) {
    return slug === 'hplan' ? '테스트 학원' : '활동 기록 없음';
  }
  const diffMs = Date.now() - new Date(latestTimestamp).getTime();
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  const diffDays = Math.floor(diffHours / 24);
  if (diffHours < 1) return `${latestSource} · 방금 전`;
  if (diffHours < 24) return `${latestSource} · ${diffHours}시간 전`;
  if (diffDays < 7) return `${latestSource} · ${diffDays}일 전`;
  return `${latestSource} · ${latestTimestamp.slice(0, 10)}`;
}

function buildDeviceAuthSummary(hokmaStatus: ModuleStatus, isSuspended: boolean, acDevices: any[]) {
  const authSummary: any = {
    status: 'none',
    earliest_expires_at: null,
    days_remaining: null,
    total_devices: acDevices.length,
    active_devices: acDevices.filter((d) => d.status === 'active').length,
    expired_devices: 0,
  };

  if (hokmaStatus === 'inactive' || isSuspended) {
    authSummary.status = 'none';
    return authSummary;
  }
  if (acDevices.length === 0) {
    authSummary.status = 'unregistered';
    return authSummary;
  }

  const activeDevices = acDevices.filter((d) => d.status === 'active');
  if (activeDevices.length === 0) {
    authSummary.status = 'revoked';
    return authSummary;
  }

  const hasAmbiguous = activeDevices.some((d) => d.has_ambiguous_sessions);
  const devicesWithSession = activeDevices.filter((d) => d.session);

  if (hasAmbiguous || devicesWithSession.length < activeDevices.length) {
    authSummary.status = 'unconfigured';
    return authSummary;
  }

  const validDevices = devicesWithSession.filter((d) => !d.session.is_expired);
  const expiredDevices = devicesWithSession.filter((d) => d.session.is_expired);
  authSummary.expired_devices = expiredDevices.length;

  if (expiredDevices.length > 0 && validDevices.length > 0) {
    authSummary.status = 'partial_expired';
    const sortedValid = [...validDevices].sort((a, b) => new Date(a.session.expires_at).getTime() - new Date(b.session.expires_at).getTime());
    authSummary.earliest_expires_at = sortedValid[0].session.expires_at;
    authSummary.days_remaining = sortedValid[0].session.days_remaining;
  } else if (expiredDevices.length > 0 && validDevices.length === 0) {
    authSummary.status = 'expired';
    const sortedExp = [...expiredDevices].sort((a, b) => new Date(b.session.expires_at).getTime() - new Date(a.session.expires_at).getTime());
    authSummary.earliest_expires_at = sortedExp[0].session.expires_at;
    authSummary.days_remaining = sortedExp[0].session.days_remaining;
  } else {
    const sortedValid = [...validDevices].sort((a, b) => new Date(a.session.expires_at).getTime() - new Date(b.session.expires_at).getTime());
    const earliest = sortedValid[0];
    authSummary.earliest_expires_at = earliest.session.expires_at;
    authSummary.days_remaining = earliest.session.days_remaining;
    authSummary.status = earliest.session.days_remaining <= 7 ? 'expiring_soon' : 'active';
  }

  return authSummary;
}

/**
 * 학원별 모듈 및 HokmaNote 라이선스 통합 현황을 조합합니다.
 */
export async function buildMasterModuleOverviews() {
  const { data: academies, error: acErr } = await supabaseAdmin
    .from('ams_academies')
    .select('id, academy_name, slug, operation_settings, created_at')
    .order('created_at', { ascending: true });

  if (acErr || !academies) {
    throw new Error(acErr?.message || '학원 목록 조회 실패');
  }

  const [{ data: rawModules, error: modErr }, { data: rawDevices }, { data: rawSessions }, { data: rawAdmins }, { data: recentLogs }] =
    await Promise.all([
      supabaseAdmin.from('academy_modules').select('*'),
      supabaseAdmin.from('academy_devices').select('*'),
      supabaseAdmin.from('device_sessions').select('id, device_id, expires_at, last_used_at, revoked_at').is('revoked_at', null),
      supabaseAdmin
        .from('ams_teachers')
        .select('academy_id, login_id, name')
        .eq('role', 'admin')
        .or('is_deleted.is.null,is_deleted.eq.false')
        .order('login_id', { ascending: true }),
      supabaseAdmin
        .from('ams_session_logs')
        .select('academy_id, session_date, created_at')
        .order('created_at', { ascending: false })
        .limit(100),
    ]);

  const sessionsByDevice = new Map<string, any[]>();
  rawSessions?.forEach((s) => {
    if (!sessionsByDevice.has(s.device_id)) sessionsByDevice.set(s.device_id, []);
    sessionsByDevice.get(s.device_id)!.push(s);
  });

  const adminsByAcademy = new Map<string, { login_id: string; name: string }[]>();
  rawAdmins?.forEach((a: any) => {
    if (!a.academy_id || !a.login_id) return;
    if (!adminsByAcademy.has(a.academy_id)) adminsByAcademy.set(a.academy_id, []);
    adminsByAcademy.get(a.academy_id)!.push({ login_id: a.login_id, name: a.name || '' });
  });

  const modulesByAcademy = new Map<string, Record<string, any>>();
  if (rawModules && !modErr) {
    rawModules.forEach((m) => {
      if (!modulesByAcademy.has(m.academy_id)) modulesByAcademy.set(m.academy_id, {});
      modulesByAcademy.get(m.academy_id)![m.module_code] = m;
    });
  }

  const devicesByAcademy = new Map<string, any[]>();
  const now = Date.now();
  rawDevices?.forEach((d) => {
    const dSessions = sessionsByDevice.get(d.id) || [];
    let sessionInfo: any = null;
    let hasAmbiguous = false;

    if (dSessions.length === 1) {
      const s = dSessions[0];
      const expTime = new Date(s.expires_at).getTime();
      sessionInfo = {
        id: s.id,
        expires_at: s.expires_at,
        last_used_at: s.last_used_at,
        is_expired: expTime <= now,
        days_remaining: Math.ceil((expTime - now) / (1000 * 60 * 60 * 24)),
      };
    } else if (dSessions.length > 1) {
      hasAmbiguous = true;
    }

    if (!devicesByAcademy.has(d.academy_id)) devicesByAcademy.set(d.academy_id, []);
    devicesByAcademy.get(d.academy_id)!.push({ ...d, session: sessionInfo, has_ambiguous_sessions: hasAmbiguous });
  });

  const latestLogByAcademy = new Map<string, string>();
  recentLogs?.forEach((log) => {
    if (log.academy_id && !latestLogByAcademy.has(log.academy_id)) {
      latestLogByAcademy.set(log.academy_id, log.created_at || log.session_date);
    }
  });

  const legacyActiveSlugs = new Set(['hokma', 'hokma-cn', 'wc-math']);

  return academies.map((ac) => {
    const isSuspended = ac.operation_settings?.is_suspended === true;
    const acModules = modulesByAcademy.get(ac.id) || {};
    const acDevices = devicesByAcademy.get(ac.id) || [];
    const hokmaDevices = acDevices.filter((d) => d.module_code !== 'amf');
    const amfDevices = acDevices.filter((d) => d.module_code === 'amf');

    let amsStatus: ModuleStatus = 'active';
    if (acModules.ams?.status) {
      amsStatus = acModules.ams.status as ModuleStatus;
    } else if (ac.slug === 'hplan' || isSuspended) {
      amsStatus = 'inactive';
    }

    let hokmaStatus: ModuleStatus = 'inactive';
    let hokmaMaxDevices = 1;
    if (acModules.hokmanote?.status) {
      hokmaStatus = acModules.hokmanote.status as ModuleStatus;
      hokmaMaxDevices = acModules.hokmanote.max_devices || 1;
    } else if (legacyActiveSlugs.has(ac.slug)) {
      hokmaStatus = 'active';
    }

    const resolvedLicense = resolveEffectiveLicenseState(
      acModules.hokmanote || { status: hokmaStatus },
      now
    );

    const amfStatus: ModuleStatus = (acModules.amf?.status as ModuleStatus) || 'inactive';
    const amfMaxDevices = acModules.amf?.max_devices || 1;
    const resolvedAmfLicense = resolveEffectiveLicenseState(
      acModules.amf || { status: amfStatus },
      now
    );

    const amsLast = latestLogByAcademy.get(ac.id);
    const hokmaLast =
      hokmaDevices.length > 0
        ? [...hokmaDevices].sort((a, b) => new Date(b.last_seen_at).getTime() - new Date(a.last_seen_at).getTime())[0].last_seen_at
        : undefined;

    let latestSource: 'AMS' | 'HokmaNote' | 'none' = 'none';
    let latestTimestamp: string | undefined;
    if (amsLast && hokmaLast) {
      if (new Date(hokmaLast) > new Date(amsLast)) {
        latestSource = 'HokmaNote';
        latestTimestamp = hokmaLast;
      } else {
        latestSource = 'AMS';
        latestTimestamp = amsLast;
      }
    } else if (hokmaLast) {
      latestSource = 'HokmaNote';
      latestTimestamp = hokmaLast;
    } else if (amsLast) {
      latestSource = 'AMS';
      latestTimestamp = amsLast;
    }

    return {
      id: ac.id,
      academy_name: ac.academy_name,
      slug: ac.slug,
      admin_accounts: adminsByAcademy.get(ac.id) || [],
      is_suspended: isSuspended,
      ams_status: amsStatus,
      hokmanote_status: hokmaStatus,
      hokmanote_max_devices: hokmaMaxDevices,
      hokmanote_auto_extend_session: Boolean(acModules.hokmanote?.auto_extend_session),
      hokmanote_license: {
        status: resolvedLicense.status,
        stored_status: resolvedLicense.storedStatus,
        expires_at: resolvedLicense.expires_at,
        grace_period_days: resolvedLicense.grace_period_days,
      },
      active_device_count: hokmaDevices.filter((d) => d.status === 'active').length,
      registered_devices: hokmaDevices,
      device_auth_summary: buildDeviceAuthSummary(hokmaStatus, isSuspended, hokmaDevices),
      is_legacy_installation: legacyActiveSlugs.has(ac.slug) && hokmaDevices.length === 0,
      amf_status: amfStatus,
      amf_max_devices: amfMaxDevices,
      amf_license: {
        status: resolvedAmfLicense.status,
        stored_status: resolvedAmfLicense.storedStatus,
        expires_at: resolvedAmfLicense.expires_at,
        grace_period_days: resolvedAmfLicense.grace_period_days,
      },
      amf_active_device_count: amfDevices.filter((d) => d.status === 'active').length,
      amf_registered_devices: amfDevices,
      amf_device_auth_summary: buildDeviceAuthSummary(amfStatus, isSuspended, amfDevices),
      latest_activity: {
        source: latestSource,
        timestamp: latestTimestamp,
        display: formatActivityDisplay(latestTimestamp, latestSource, ac.slug),
      },
    };
  });
}
