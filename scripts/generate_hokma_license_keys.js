/**
 * HokmaNote 라이선스 서명용 Ed25519 키 쌍 생성 스크립트
 *
 * 실행:
 *   node scripts/generate_hokma_license_keys.js
 *
 * 주의:
 * - 출력된 개인키(HOKMANOTE_LICENSE_PRIVATE_KEY)는 절대 Git/코드에 커밋하지 마세요.
 * - .env.local 및 Vercel 환경변수에만 등록하고, 1Password 등 안전한 금고에 별도 백업하세요.
 */

const crypto = require('crypto');

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

// 공개키 Raw 32바이트(Base64) 및 JWK 추출 (호크마노트 클라이언트 환경별 참고용)
const pubKeyObj = crypto.createPublicKey(publicKey);
const pubJwk = pubKeyObj.export({ format: 'jwk' });
const pubSpkiDer = pubKeyObj.export({ type: 'spki', format: 'der' });
const pubRawBytes = pubSpkiDer.subarray(pubSpkiDer.length - 32);

const escapedPrivatePem = privateKey.trim().replace(/\n/g, '\\n');

console.log('====================================================================');
console.log('1) AMS 서버 환경변수 (.env.local / Vercel) - 절대 외부 노출 및 커밋 금지');
console.log('====================================================================');
console.log(`HOKMANOTE_LICENSE_PRIVATE_KEY="${escapedPrivatePem}"`);
console.log('');
console.log('--- (멀티라인 PEM 원본 - Vercel UI 직접 붙여넣기 시 사용 가능) ---');
console.log(privateKey.trim());
console.log('');
console.log('====================================================================');
console.log('2) 호크마노트(로컬 앱) 내장용 공개키');
console.log('====================================================================');
console.log('[SPKI PEM 형식 - Node.js / Python cryptography / Swift CryptoKit 권장]');
console.log(publicKey.trim());
console.log('');
console.log('[Raw 32-byte Base64 형식]');
console.log(pubRawBytes.toString('base64'));
console.log('');
console.log('[JWK 형식]');
console.log(JSON.stringify(pubJwk, null, 2));
console.log('====================================================================');
