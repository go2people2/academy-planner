import { NextRequest, NextResponse } from 'next/server';
import { verifyHostRequest } from '@/lib/server/hostAuth';
import {
  createQuizAdminClient,
  getQuizBroadcastChannel,
  mintRealtimeBroadcastJwt,
  QUIZ_BROADCAST_EVENT,
} from '@/lib/server/quizRequestsHelper';

const supabaseAdmin = createQuizAdminClient();

/**
 * GET /api/app/v1/quiz-requests/realtime-config
 * 호크마노트가 우리 학원의 Private Broadcast 채널만 안전하게 구독할 수 있도록
 * supabase_url, anon_key, 15분 단기 JWT, 채널/이벤트 정보를 반환한다.
 * (service_role 키는 절대 노출하지 않음)
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await verifyHostRequest(req, supabaseAdmin);
    if (!auth.ok) {
      return NextResponse.json(
        { success: false, error_code: auth.errorCode, error: auth.error },
        { status: auth.status }
      );
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
    if (!supabaseUrl || !anonKey) {
      return NextResponse.json(
        { success: false, error: 'Realtime 접속 환경 설정이 완료되지 않았습니다.' },
        { status: 500 }
      );
    }

    const minted = mintRealtimeBroadcastJwt(auth.academyId, auth.deviceId);

    return NextResponse.json({
      success: true,
      supabase_url: supabaseUrl,
      anon_key: anonKey,
      mode: 'broadcast',
      private: true,
      channel: getQuizBroadcastChannel(auth.academyId),
      event: QUIZ_BROADCAST_EVENT,
      table: 'ams_quiz_requests',
      jwt: minted?.token || null,
      jwt_expires_at: minted?.expiresAt || null,
      jwt_configured: Boolean(minted),
    });
  } catch (err) {
    console.error('[v1/quiz-requests/realtime-config] Fatal:', err instanceof Error ? err.message : 'unknown');
    return NextResponse.json({ success: false, error: '서버 내부 오류가 발생했습니다.' }, { status: 500 });
  }
}
