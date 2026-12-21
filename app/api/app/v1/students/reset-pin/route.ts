import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { supabaseAdmin, authenticateDeviceRequest } from '../../wrong-answers/authHelper';

/**
 * 💡 POST /api/app/v1/students/reset-pin
 * 학생 모바일 4자리 PIN 번호 초기화 (student_users)
 */
export async function POST(req: NextRequest) {
  try {
    // 1. 기기 토큰 검증 및 academy_id 추출 (학원 격리 보장)
    const auth = await authenticateDeviceRequest(req);
    if (!auth.success) return auth.response;
    const academyId = auth.academyId;

    // 2. 요청 Body 파싱 및 유효성 검증
    let body: any = {};
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { success: false, error: '유효한 JSON 요청 본문이 필요합니다.' },
        { status: 400 }
      );
    }

    const studentId = body?.student_id?.trim();
    if (!studentId) {
      return NextResponse.json(
        { success: false, error: 'student_id가 누락되었습니다.' },
        { status: 400 }
      );
    }

    let rawPin = body?.pin;
    let pinStr = typeof rawPin === 'string' ? rawPin.trim() : (typeof rawPin === 'number' ? String(rawPin).trim() : '1234');
    if (!pinStr) pinStr = '1234';

    if (!/^\d{4,8}$/.test(pinStr)) {
      return NextResponse.json(
        { success: false, error: 'PIN은 4자리 이상 8자리 이하의 숫자여야 합니다.' },
        { status: 400 }
      );
    }

    // 3. 해당 학원에 소속된 학생인지 검증 (학원 격리 및 타 학원 침범 차단)
    const { data: student, error: studentErr } = await supabaseAdmin
      .from('ams_students')
      .select('id, name, teacher_id, grade')
      .eq('id', studentId)
      .eq('academy_id', academyId)
      .maybeSingle();

    if (studentErr || !student) {
      return NextResponse.json(
        { success: false, error: '해당 학원에 존재하지 않는 학생 ID이거나 접근 권한이 없습니다.' },
        { status: 404 }
      );
    }

    // 4. 모바일 앱 규격에 맞춰 bcrypt($2a$06$) 해싱
    const hashedPin = bcrypt.hashSync(pinStr, 6);

    // 5-1. student_users 테이블에서 id + academy_id로 1차 업데이트 시도
    const { data: updated, error: updateErr } = await supabaseAdmin
      .from('student_users')
      .update({
        pin_code_hash: hashedPin,
        failed_login_attempts: 0,
      })
      .eq('id', studentId)
      .eq('academy_id', academyId)
      .select('id');

    if (updateErr) {
      console.error('Failed to update student_users pin_code_hash:', updateErr);
      return NextResponse.json(
        { success: false, error: 'PIN 초기화 중 데이터베이스 오류가 발생했습니다.' },
        { status: 500 }
      );
    }

    // 5-2. 1차 업데이트 대상이 없는 경우: 같은 학원 내 name 단일 매칭 확인 후 업데이트 또는 자동 생성
    if (!updated || updated.length === 0) {
      const { data: matchedByName, error: nameErr } = await supabaseAdmin
        .from('student_users')
        .select('id')
        .eq('academy_id', academyId)
        .eq('name', student.name);

      if (nameErr) {
        console.error('Failed to lookup student_users by name:', nameErr);
        return NextResponse.json(
          { success: false, error: '학생 로그인 계정 조회 중 오류가 발생했습니다.' },
          { status: 500 }
        );
      }

      if (matchedByName && matchedByName.length > 1) {
        return NextResponse.json(
          { success: false, error: '동명이인 학생 계정이 여러 개 존재하여 자동으로 PIN을 초기화할 수 없습니다.' },
          { status: 409 }
        );
      }

      if (matchedByName && matchedByName.length === 1) {
        const { error: fallbackUpdateErr } = await supabaseAdmin
          .from('student_users')
          .update({
            pin_code_hash: hashedPin,
            failed_login_attempts: 0,
          })
          .eq('id', matchedByName[0].id)
          .eq('academy_id', academyId);

        if (fallbackUpdateErr) {
          console.error('Failed to update matched student_users by name:', fallbackUpdateErr);
          return NextResponse.json(
            { success: false, error: 'PIN 초기화 중 데이터베이스 오류가 발생했습니다.' },
            { status: 500 }
          );
        }
      } else {
        // student_users.teacher_id는 구 teachers(id)를 참조하므로, 존재하지 않으면 null로 안전 처리
        let validLegacyTeacherId: string | null = null;
        if (student.teacher_id) {
          const { data: legacyTeacher } = await supabaseAdmin
            .from('teachers')
            .select('id')
            .eq('id', student.teacher_id)
            .maybeSingle();
          if (legacyTeacher?.id) {
            validLegacyTeacherId = legacyTeacher.id;
          }
        }

        // student_users 계정이 아직 없는 신규 학생 -> ams_students 정보로 자동 생성
        const { error: insertErr } = await supabaseAdmin
          .from('student_users')
          .insert({
            id: student.id,
            academy_id: academyId,
            name: student.name,
            teacher_id: validLegacyTeacherId,
            grade: student.grade || null,
            pin_code_hash: hashedPin,
            failed_login_attempts: 0,
          });

        if (insertErr) {
          console.error('Failed to auto-create student_users for reset-pin:', insertErr.code, insertErr.message);
          return NextResponse.json(
            { success: false, error: '학생 로그인 계정 생성 중 오류가 발생했습니다.' },
            { status: 500 }
          );
        }
      }
    }

    return NextResponse.json({
      success: true,
      message: 'PIN이 성공적으로 초기화되었습니다.',
    });
  } catch (err: any) {
    console.error('Exception in reset-pin route:', err);
    return NextResponse.json(
      { success: false, error: '서버 내부 오류가 발생했습니다.' },
      { status: 500 }
    );
  }
}
