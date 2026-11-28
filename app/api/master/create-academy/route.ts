import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import {
  DUPLICATE_LOGIN_ID_MESSAGE,
  isAuthDuplicateEmailError,
  normalizeTeacherLoginId,
} from '@/lib/teacherIdPolicy';
import { findTeacherByNormalizedLoginId } from '@/lib/server/teacherLoginLookup';

// 💡 안전한 서버 사이드 Admin 클라이언트 생성 (Auth 유저 생성 권한 필요)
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

export async function POST(req: NextRequest) {
  try {
    // 💡 1. [보안] Bearer 토큰 파싱 및 인증 사용자 검증
    const authHeader = req.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json(
        { success: false, error: '인증 토큰이 누락되었거나 형식이 올바르지 않습니다.' },
        { status: 401 }
      );
    }

    const token = authHeader.substring(7);
    const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(token);

    if (authError || !user) {
      return NextResponse.json(
        { success: false, error: '인증되지 않았거나 만료된 세션입니다.' },
        { status: 401 }
      );
    }

    // 💡 2. [보안] Master Role 서버 검증 (ams_teachers 및 app_metadata)
    const { data: teacher, error: teacherErr } = await supabaseAdmin
      .from('ams_teachers')
      .select('role')
      .eq('user_id', user.id)
      .maybeSingle();

    if (teacherErr) {
      return NextResponse.json(
        { success: false, error: '권한 조회 중 오류가 발생했습니다.' },
        { status: 500 }
      );
    }

    const isMaster = user.app_metadata?.role === 'master' || teacher?.role === 'master';
    if (!isMaster) {
      return NextResponse.json(
        { success: false, error: '권한이 없습니다. (Master 권한 필요)' },
        { status: 403 }
      );
    }

    // 💡 3. Body 파싱 및 파라미터 유효성 검증
    const body = await req.json();
    const { academyName, slug, username, password, isHokmanoteOnly } = body;

    // 1. 파라미터 유효성 검증
    if (isHokmanoteOnly) {
      if (!academyName || !slug) {
        return NextResponse.json(
          { success: false, error: '학원 이름과 영문 슬러그를 입력해 주세요.' },
          { status: 400 }
        );
      }
    } else {
      if (!academyName || !slug || !username || !password) {
        return NextResponse.json(
          { success: false, error: '모든 필수 입력 값을 기입해 주세요.' },
          { status: 400 }
        );
      }
    }

    const cleanSlug = slug.trim().toLowerCase();

    // 2. 슬러그 중복 검사
    const { data: existingAc } = await supabaseAdmin
      .from('ams_academies')
      .select('id')
      .eq('slug', cleanSlug)
      .maybeSingle();

    if (existingAc) {
      return NextResponse.json(
        { success: false, error: `슬러그 [${cleanSlug}]는 이미 사용 중입니다. 다른 슬러그를 지정해 주세요.` },
        { status: 400 }
      );
    }

    // 💡 분기 A: 오답노트(HokmaNote) 전용 신규 학원 등록 (AMS 교사 및 Auth 계정 미생성)
    if (isHokmanoteOnly) {
      // 1) ams_academies 생성 (admin_password는 null)
      const { data: academyData, error: acError } = await supabaseAdmin
        .from('ams_academies')
        .insert([
          {
            academy_name: academyName.trim(),
            slug: cleanSlug,
            theme: 'blue',
            admin_password: null,
            operation_settings: {
              holidays: [],
              test_presets: [],
              timer_presets: [12, 40, 45],
              late_threshold: 10,
              alert_threshold: 15,
              default_score_cut: 70,
              first_period_time: '16:00',
              textbook_categories: ['초5', '초6', '중1', '중2', '중3', '대수', '미적분1', '확통']
            }
          }
        ])
        .select('id')
        .single();

      if (acError || !academyData) {
        console.error('HokmaNote-only Academy Insert Error:', acError);
        return NextResponse.json(
          { success: false, error: `학원 정보 저장 실패: ${acError?.message || '알 수 없는 오류'}` },
          { status: 400 }
        );
      }

      const academyId = academyData.id;

      // 2) academy_modules 초기화 (ams: inactive, hokmanote: pending_setup, max_devices: 1)
      const { error: modError } = await supabaseAdmin
        .from('academy_modules')
        .insert([
          {
            academy_id: academyId,
            module_code: 'ams',
            status: 'inactive',
            max_devices: 1,
            plan_code: 'standard'
          },
          {
            academy_id: academyId,
            module_code: 'hokmanote',
            status: 'pending_setup',
            max_devices: 1,
            plan_code: 'standard'
          }
        ]);

      if (modError) {
        console.error('HokmaNote-only Module Insert Error:', modError);
        // 롤백: 생성된 ams_academies 삭제
        await supabaseAdmin.from('ams_academies').delete().eq('id', academyId);
        return NextResponse.json(
          { success: false, error: `모듈 권한 초기화 실패: ${modError.message}` },
          { status: 500 }
        );
      }

      return NextResponse.json({
        success: true,
        message: '오답노트 전용 학원이 성공적으로 개설되었습니다. 모듈 관리에서 설치 코드를 발급해 주세요.',
        academyId,
        isHokmanoteOnly: true
      });
    }

    // 💡 분기 B: 기존 AMS 학원 개설 (기존 로직 100% 유지)
    const cleanUsername = normalizeTeacherLoginId(username);

    // 2-1. ams_teachers 전역 login_id 중복 사전 검사 (Auth 생성 전 차단, LOWER(TRIM(login_id)) 기준)
    const { data: existingTeacher, error: dupCheckErr } = await findTeacherByNormalizedLoginId(
      supabaseAdmin,
      cleanUsername
    );

    if (dupCheckErr) {
      console.error('Teacher Duplicate Check Error:', dupCheckErr.code || 'unknown');
      return NextResponse.json(
        { success: false, error: '아이디 중복 확인 중 데이터베이스 오류가 발생했습니다.' },
        { status: 500 }
      );
    }

    if (existingTeacher) {
      return NextResponse.json(
        { success: false, error_code: 'LOGIN_ID_IN_USE', error: DUPLICATE_LOGIN_ID_MESSAGE },
        { status: 409 }
      );
    }

    // 3. Supabase Auth 유저 생성 (이메일 기반 매핑 포맷)
    const email = `${cleanUsername}@hokma-academy.com`;
    const { data: authData, error: createAuthError } = await supabaseAdmin.auth.admin.createUser({
      email: email,
      password: password,
      email_confirm: true,
    });

    if (createAuthError || !authData.user) {
      if (isAuthDuplicateEmailError(createAuthError)) {
        return NextResponse.json(
          { success: false, error_code: 'LOGIN_ID_IN_USE', error: DUPLICATE_LOGIN_ID_MESSAGE },
          { status: 409 }
        );
      }
      console.error('Auth User Creation Error:', createAuthError?.code || 'unknown');
      return NextResponse.json(
        { success: false, error: '인증 계정 생성에 실패했습니다. 잠시 후 다시 시도해 주세요.' },
        { status: 400 }
      );
    }

    const userId = authData.user.id;

    // 4. ams_academies 학원 테이블 인서트
    const { data: academyData, error: acError } = await supabaseAdmin
      .from('ams_academies')
      .insert([
        {
          academy_name: academyName.trim(),
          slug: cleanSlug,
          theme: 'blue',
          admin_password: password,
          operation_settings: {
            holidays: [],
            test_presets: [],
            timer_presets: [12, 40, 45],
            late_threshold: 10,
            alert_threshold: 15,
            default_score_cut: 70,
            first_period_time: '16:00',
            textbook_categories: ['초5', '초6', '중1', '중2', '중3', '대수', '미적분1', '확통']
          }
        }
      ])
      .select('id')
      .single();

    if (acError) {
      console.error('Academy Insert Error:', acError);
      // 💡 롤백: 생성된 Auth 유저 삭제
      await supabaseAdmin.auth.admin.deleteUser(userId);
      return NextResponse.json(
        { success: false, error: `학원 정보 저장 실패: ${acError.message}` },
        { status: 400 }
      );
    }

    const academyId = academyData.id;

    // 5. ams_teachers 선생님 테이블 인서트 및 연동
    const { data: teacherData, error: tError } = await supabaseAdmin
      .from('ams_teachers')
      .insert([
        {
          academy_id: academyId,
          name: '원장선생님',
          login_id: cleanUsername,
          password: password,
          role: 'admin',
          user_id: userId,
          initials: 'M'
        }
      ])
      .select('id')
      .single();

    if (tError) {
      console.error('Teacher Insert Error:', tError.code || 'unknown');
      // 💡 롤백: 이번 요청에서 새로 만든 학원 행과 Auth 유저만 삭제
      await supabaseAdmin.from('ams_academies').delete().eq('id', academyId);
      await supabaseAdmin.auth.admin.deleteUser(userId);
      if (tError.code === '23505') {
        return NextResponse.json(
          { success: false, error_code: 'LOGIN_ID_IN_USE', error: DUPLICATE_LOGIN_ID_MESSAGE },
          { status: 409 }
        );
      }
      return NextResponse.json(
        { success: false, error: '선생님 계정 연동 중 데이터베이스 오류가 발생했습니다.' },
        { status: 400 }
      );
    }

    // 💡 6. 생성된 원장선생님 Auth 계정에 app_metadata 동기화 설정 (권한 검증용)
    const { error: authMetaError } = await supabaseAdmin.auth.admin.updateUserById(userId, {
      app_metadata: {
        role: 'admin',
        academy_id: academyId,
        teacher_id: teacherData.id
      }
    });

    if (authMetaError) {
      console.error('Auth User app_metadata Sync Error:', authMetaError);
      // 💡 롤백: 생성된 선생님 정보, 학원 정보 및 Auth 유저 삭제
      await supabaseAdmin.from('ams_teachers').delete().eq('id', teacherData.id);
      await supabaseAdmin.from('ams_academies').delete().eq('id', academyId);
      await supabaseAdmin.auth.admin.deleteUser(userId);
      return NextResponse.json(
        { success: false, error: `선생님 권한 동기화 실패: ${authMetaError.message}` },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      message: '학원 및 관리자 계정이 성공적으로 자동 개설되었습니다.',
      academyId,
      userId
    });

  } catch (err: any) {
    console.error('Create Academy Fatal Error:', err);
    return NextResponse.json(
      { success: false, error: '서버 내부 오류가 발생했습니다.' },
      { status: 500 }
    );
  }
}
