import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { env } from '@/config/env';

const QR_VERSION_PREFIX = 'ABQR1';

export interface SignedQrPayload {
  rawToken: string;
  tokenHash: string;
  tokenPrefix: string;
}

export function hashQrToken(rawToken: string): string {
  return crypto
    .createHmac('sha256', env.QR_SIGNING_SECRET)
    .update(rawToken.trim())
    .digest('hex');
}

/**
 * Generates an unpredictable CSPRNG token bound with an HMAC tag.
 * Encodes zero customer PII in the token itself.
 */
export function issueSignedQrToken(): SignedQrPayload {
  const randomPayload = crypto.randomBytes(18).toString('base64url');
  const signatureTag = crypto
    .createHmac('sha256', env.QR_SIGNING_SECRET)
    .update(randomPayload)
    .digest('base64url')
    .slice(0, 16);

  const rawToken = `${QR_VERSION_PREFIX}.${randomPayload}.${signatureTag}`;
  return {
    rawToken,
    tokenHash: hashQrToken(rawToken),
    tokenPrefix: rawToken.slice(0, 14),
  };
}

export function verifySignedQrStructure(rawToken: string): boolean {
  const parts = rawToken.trim().split('.');
  if (parts.length !== 3 || parts[0] !== QR_VERSION_PREFIX) {
    return false;
  }
  const [, randomPayload, providedTag] = parts;
  if (!randomPayload || !providedTag) return false;

  const expectedTag = crypto
    .createHmac('sha256', env.QR_SIGNING_SECRET)
    .update(randomPayload)
    .digest('base64url')
    .slice(0, 16);

  const expectedBuf = Buffer.from(expectedTag);
  const providedBuf = Buffer.from(providedTag);
  if (expectedBuf.length !== providedBuf.length) return false;

  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

export async function renderQrCodeDataUrl(content: string): Promise<string> {
  return QRCode.toDataURL(content, {
    errorCorrectionLevel: 'M',
    margin: 2,
    width: 256,
  });
}
