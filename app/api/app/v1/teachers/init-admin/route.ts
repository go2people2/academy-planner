import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';
import {
  DUPLICATE_LOGIN_ID_MESSAGE,
  isAuthDuplicateEmailError,
  normalizeTeacherLoginId,
} from '@/lib/teacherIdPolicy';
import { findTeacherByNormalizedLoginId } from '@/lib/server/teacherLoginLookup';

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

// 💡 디바이스/호스트 토큰 서명 및 만료 검증 헬퍼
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
      return { valid: false };
    }
    return { valid: true, payload };
  } catch {
    return { valid: false };
  }
}

export async function POST(req: NextRequest) {
  try {
    // 1. Bearer 호스트 토큰 추출 및 서명 검증
    const authHeader = req.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json(
        { success: false, error: '호스트 인증 토큰이 누락되었습니다.' },
        { status: 401 }
      );
    }

    const token = authHeader.substring(7);
    const tokenCheck = verifyDeviceToken(token);
    if (!tokenCheck.valid || !tokenCheck.payload) {
      return NextResponse.json(
        { success: false, error: '유효하지 않거나 만료된 호스트 토큰입니다.' },
        { status: 401 }
      );
    }

    const { device_id, academy_id: amsAcademyId, slug } = tokenCheck.payload;

    if (!device_id || !amsAcademyId || !slug) {
      return NextResponse.json(
        { success: false, error: '호스트 토큰 페이로드가 올바르지 않습니다.' },
        { status: 401 }
      );
    }

    // 2. 호스트 기기 상태 검증 (차단 기기 방어)
    const { data: device, error: devErr } = await supabaseAdmin
      .from('academy_devices')
      .select('id, status, academy_id')
      .eq('id', device_id)
      .maybeSingle();

    if (devErr || !device || device.status === 'revoked') {
      return NextResponse.json(
        { success: false, error_code: 'DEVICE_REVOKED', error: '등록이 해제된 호스트입니다.' },
        { status: 401 }
      );
    }

    // 3. 오답노트 모듈 이용 권한 검증
    const { data: mod } = await supabaseAdmin
      .from('academy_modules')
      .select('status')
      .eq('academy_id', amsAcademyId)
      .eq('module_code', 'hokmanote')
      .maybeSingle();

    if (mod && ['inactive', 'suspended'].includes(mod.status)) {
      return NextResponse.json(
        { success: false, error_code: 'MODULE_SUSPENDED', error: '오답노트 모듈 이용 권한이 정지되었거나 비활성 상태입니다.' },
        { status: 403 }
      );
    }

    // 4. 요청 Body 파싱 및 유효성 검증
    const body = await req.json();
    const { name, username, password } = body;

    const cleanName = strVal(name).trim() || '원장선생님';
    const cleanUsername = normalizeTeacherLoginId(username);
    const rawPassword = strVal(password);

    if (!cleanUsername || cleanUsername.length < 3) {
      return NextResponse.json(
        { success: false, error: '원장 아이디는 최소 3자 이상이어야 합니다.' },
        { status: 400 }
      );
    }

    if (!rawPassword || rawPassword.length < 6) {
      return NextResponse.json(
        { success: false, error: '비밀번호는 최소 6자 이상이어야 합니다.' },
        { status: 400 }
      );
    }

    // 5. 기존 원장(admin) 계정 존재 여부 확인
    // (기존 admin이 있는 경우 중복 생성하지 않고 일치하는 계정 정보를 확인하여 재로그인 지원)
    const { data: existingAdmins, error: adminQueryErr } = await supabaseAdmin
      .from('ams_teachers')
      .select('id, name, login_id, user_id, academy_id, password')
      .eq('academy_id', amsAcademyId)
      .eq('role', 'admin');

    if (adminQueryErr) {
      console.error('[init-admin] Failed to query existing admin:', adminQueryErr);
      return NextResponse.json(
        { success: false, error: '기존 계정 조회 중 데이터베이스 오류가 발생했습니다.' },
        { status: 500 }
      );
    }

    if (existingAdmins && existingAdmins.length > 0) {
      // 1) 입력한 아이디와 일치하는 원장 계정 탐색
      const matchedAdmin = existingAdmins.find(
        (a) => a.login_id?.toLowerCase() === cleanUsername
      );

      if (matchedAdmin) {
        // 2) 비밀번호 검증 (Supabase Auth 또는 ams_teachers 비밀번호 확인)
        let isPasswordValid = false;
        const adminEmail = `${cleanUsername}@hokma-academy.com`;
        const { data: signInData, error: signInErr } = await supabaseAdmin.auth.signInWithPassword({
          email: adminEmail,
          password: rawPassword,
        });

        if (!signInErr && signInData?.user) {
          isPasswordValid = true;
        } else if (matchedAdmin.password && matchedAdmin.password === rawPassword) {
          isPasswordValid = true;
          if (matchedAdmin.user_id) {
            try {
              await supabaseAdmin.auth.admin.updateUserById(matchedAdmin.user_id, {
                password: rawPassword,
              });
            } catch (syncErr) {
              console.warn('[init-admin] Failed to sync auth password:', syncErr);
            }
          }
        }

        if (!isPasswordValid) {
          return NextResponse.json(
            {
              success: false,
              error: '기존에 등록된 원장 계정의 비밀번호와 일치하지 않습니다. 올바른 비밀번호를 입력해 주세요.',
              code: 'INVALID_CREDENTIALS',
            },
            { status: 401 }
          );
        }

        // 비밀번호 검증 성공: 인증된 원장 정보 반환
        return NextResponse.json({
          success: true,
          already_exists: true,
          verified: true,
          teacher_id: matchedAdmin.id,
          username: matchedAdmin.login_id,
          name: matchedAdmin.name,
          message: '기존 원장 계정 인증이 확인되었습니다. 로컬 관리자 연결을 완료합니다.',
        });
      } else {
        // 기존 원장 목록은 있으나, 입력한 아이디와 일치하는 원장이 없는 경우
        const registeredIds = existingAdmins
          .map((a) => a.login_id)
          .filter(Boolean)
          .join(', ');

        return NextResponse.json(
          {
            success: false,
            error: `해당 학원에는 기존 원장 계정(${registeredIds})이 등록되어 있습니다. 기존 원장 아이디 중 하나로 입력해 주세요.`,
            existing_usernames: existingAdmins.map((a) => a.login_id),
          },
          { status: 409 }
        );
      }
    }

    // 5-1. 신규 등록 경로 진입 전 ams_teachers 전역 login_id 중복 사전 검사 (LOWER(TRIM(login_id)) 기준)
    const { data: existingGlobalTeacher, error: dupCheckErr } = await findTeacherByNormalizedLoginId(
      supabaseAdmin,
      cleanUsername
    );

    if (dupCheckErr) {
      console.error('[init-admin] Failed to check duplicate login_id:', dupCheckErr.code || 'unknown');
      return NextResponse.json(
        { success: false, error: '아이디 중복 확인 중 데이터베이스 오류가 발생했습니다.' },
        { status: 500 }
      );
    }

    if (existingGlobalTeacher) {
      return NextResponse.json(
        { success: false, error_code: 'LOGIN_ID_IN_USE', error: DUPLICATE_LOGIN_ID_MESSAGE },
        { status: 409 }
      );
    }

    // 6. Supabase Auth 유저 생성 (이메일: "${cleanUsername}@hokma-academy.com")
    // 신규 등록 경로에서는 기존 Auth 계정의 비밀번호를 절대 변경하지 않고 409 반환
    const email = `${cleanUsername}@hokma-academy.com`;

    const { data: existingAuthUsers } = await supabaseAdmin.auth.admin.listUsers();
    const matchedUser = existingAuthUsers?.users?.find(u => u.email?.toLowerCase() === email);

    if (matchedUser) {
      return NextResponse.json(
        { success: false, error_code: 'LOGIN_ID_IN_USE', error: DUPLICATE_LOGIN_ID_MESSAGE },
        { status: 409 }
      );
    }

    const { data: authData, error: createAuthErr } = await supabaseAdmin.auth.admin.createUser({
      email: email,
      password: rawPassword,
      email_confirm: true,
    });

    if (createAuthErr || !authData.user) {
      if (isAuthDuplicateEmailError(createAuthErr)) {
        return NextResponse.json(
          { success: false, error_code: 'LOGIN_ID_IN_USE', error: DUPLICATE_LOGIN_ID_MESSAGE },
          { status: 409 }
        );
      }
      console.error('[init-admin] Auth User Creation Error:', createAuthErr?.code || 'unknown');
      return NextResponse.json(
        { success: false, error: '인증 계정 생성에 실패했습니다. 잠시 후 다시 시도해 주세요.' },
        { status: 400 }
      );
    }
    const userId = authData.user.id;

    // 7. ams_teachers 테이블에 원장 레코드 생성
    const { data: newTeacher, error: tErr } = await supabaseAdmin
      .from('ams_teachers')
      .insert([
        {
          academy_id: amsAcademyId,
          name: cleanName,
          login_id: cleanUsername,
          password: rawPassword,
          role: 'admin',
          user_id: userId,
          initials: 'M',
        },
      ])
      .select('id, name, login_id')
      .single();

    if (tErr || !newTeacher) {
      // 이번 요청에서 새로 생성한 Auth 유저만 롤백
      await supabaseAdmin.auth.admin.deleteUser(userId);
      if (tErr?.code === '23505') {
        return NextResponse.json(
          { success: false, error_code: 'LOGIN_ID_IN_USE', error: DUPLICATE_LOGIN_ID_MESSAGE },
          { status: 409 }
        );
      }
      console.error('[init-admin] Teacher Insert Error:', tErr?.code || 'unknown');
      return NextResponse.json(
        { success: false, error: '원장 프로필 등록 중 데이터베이스 오류가 발생했습니다.' },
        { status: 500 }
      );
    }

    // 8. Auth 유저 app_metadata 동기화 (권한 검증용)
    await supabaseAdmin.auth.admin.updateUserById(userId, {
      app_metadata: {
        role: 'admin',
        academy_id: amsAcademyId,
        teacher_id: newTeacher.id,
      },
    });

    // ⚠️ 철칙 준수: academy_modules의 ams 상태는 절대 건드리지 않음 (inactive 유지)

    return NextResponse.json({
      success: true,
      already_exists: false,
      teacher_id: newTeacher.id,
      username: newTeacher.login_id,
      name: newTeacher.name,
      message: '원장 계정이 성공적으로 등록되었습니다.',
    });
  } catch (err: any) {
    console.error('[init-admin] Fatal Exception:', err);
    return NextResponse.json(
      { success: false, error: '서버 내부 오류가 발생했습니다.' },
      { status: 500 }
    );
  }
}

function strVal(v: any): string {
  return typeof v === 'string' ? v : '';
}
