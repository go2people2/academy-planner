import crypto from 'crypto';
import type { LicenseStatus } from '@/types/modules';

export interface HokmaLicenseTokenPayload {
  academy_id: string;
  device_id: string;
  status: LicenseStatus;
  expires_at: string | null;
  grace_period_days: number;
  iat: number;
}

/**
 * 환경변수의 PEM 문자열 개행/따옴표 포맷을 정규화합니다.
 * (.env.local / Vercel 환경변수의 리터럴 \n 이스케이프 및 멀티라인 모두 지원)
 */
function normalizePemString(raw: string): string {
  let trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  const normalized = trimmed.replace(/\\n/g, '\n');

  // Base64로 한 번 더 감싸서 저장된 PEM 대응
  if (!normalized.startsWith('-----BEGIN')) {
    const decoded = Buffer.from(normalized, 'base64').toString('utf8').trim();
    if (decoded.startsWith('-----BEGIN')) {
      return decoded;
    }
  }
  return normalized;
}

/**
 * 환경변수 HOKMANOTE_LICENSE_PRIVATE_KEY에서 Ed25519 개인키를 로드합니다.
 */
export function loadLicensePrivateKey(privateKeyOverride?: crypto.KeyObject | string): crypto.KeyObject {
  if (privateKeyOverride) {
    const keyObj =
      typeof privateKeyOverride === 'string'
        ? crypto.createPrivateKey(normalizePemString(privateKeyOverride))
        : privateKeyOverride;
    if (keyObj.asymmetricKeyType !== 'ed25519') {
      throw new Error('라이선스 개인키는 Ed25519 알고리즘이어야 합니다.');
    }
    return keyObj;
  }

  const rawEnvKey = process.env.HOKMANOTE_LICENSE_PRIVATE_KEY;
  if (!rawEnvKey || !rawEnvKey.trim()) {
    throw new Error('서버 환경변수 HOKMANOTE_LICENSE_PRIVATE_KEY가 설정되지 않았습니다.');
  }

  const keyObj = crypto.createPrivateKey(normalizePemString(rawEnvKey));
  if (keyObj.asymmetricKeyType !== 'ed25519') {
    throw new Error('HOKMANOTE_LICENSE_PRIVATE_KEY가 유효한 Ed25519 개인키가 아닙니다.');
  }
  return keyObj;
}

/**
 * Ed25519 (alg: "EdDSA") JWT 서명 토큰(signed_token)을 생성합니다.
 */
export function signHokmaLicenseToken(
  payloadInput: Omit<HokmaLicenseTokenPayload, 'iat'> & { iat?: number },
  privateKeyOverride?: crypto.KeyObject | string
): string {
  const privateKey = loadLicensePrivateKey(privateKeyOverride);
  const headerB64 = Buffer.from(JSON.stringify({ alg: 'EdDSA', typ: 'JWT' })).toString('base64url');
  const payload: HokmaLicenseTokenPayload = {
    academy_id: payloadInput.academy_id,
    device_id: payloadInput.device_id,
    status: payloadInput.status,
    expires_at: payloadInput.expires_at,
    grace_period_days: payloadInput.grace_period_days,
    iat: typeof payloadInput.iat === 'number' ? payloadInput.iat : Math.floor(Date.now() / 1000),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signingInput = `${headerB64}.${payloadB64}`;
  const signatureB64 = crypto.sign(null, Buffer.from(signingInput, 'utf8'), privateKey).toString('base64url');

  return `${signingInput}.${signatureB64}`;
}

/**
 * 공개키로 EdDSA JWT 라이선스 토큰의 서명과 구조를 검증합니다. (테스트 및 자기 검증용)
 */
export function verifyHokmaLicenseToken(
  token: string,
  publicKeyInput: crypto.KeyObject | string
): { valid: boolean; payload?: HokmaLicenseTokenPayload; error?: string } {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) {
      return { valid: false, error: 'INVALID_JWT_FORMAT' };
    }
    const [headerB64, payloadB64, signatureB64] = parts;
    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
    if (header.alg !== 'EdDSA') {
      return { valid: false, error: 'UNSUPPORTED_ALG' };
    }

    const publicKey =
      typeof publicKeyInput === 'string'
        ? crypto.createPublicKey(normalizePemString(publicKeyInput))
        : publicKeyInput;

    const signingInput = `${headerB64}.${payloadB64}`;
    const signatureBuf = Buffer.from(signatureB64, 'base64url');
    const isVerified = crypto.verify(null, Buffer.from(signingInput, 'utf8'), publicKey, signatureBuf);
    if (!isVerified) {
      return { valid: false, error: 'INVALID_SIGNATURE' };
    }

    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as HokmaLicenseTokenPayload;
    return { valid: true, payload };
  } catch (err: any) {
    return { valid: false, error: err?.message || 'VERIFY_FAILED' };
  }
}
