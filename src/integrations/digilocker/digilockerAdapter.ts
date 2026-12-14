import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { Schema, model, models, type Document, type Model, type Types } from 'mongoose';
import { env, integrationFlags } from '@/config/env';
import { BadRequestError, ForbiddenError, NotFoundError } from '@/utils/errors';

interface DigiLockerSessionDoc extends Document {
  _id: Types.ObjectId;
  stateToken: string;
  codeVerifier: string;
  applicantName: string;
  status: 'PENDING' | 'VERIFIED' | 'FAILED';
  mode: 'live-oauth' | 'dev-sandbox';
  maskedAadhaar?: string;
  verifiedHolderName?: string;
  digiLockerRefId?: string;
  expiresAt: Date;
}

const digiLockerSessionSchema = new Schema<DigiLockerSessionDoc>(
  {
    stateToken: { type: String, required: true, unique: true, index: true },
    codeVerifier: { type: String, required: true },
    applicantName: { type: String, required: true, trim: true },
    status: {
      type: String,
      enum: ['PENDING', 'VERIFIED', 'FAILED'],
      default: 'PENDING',
    },
    mode: {
      type: String,
      enum: ['live-oauth', 'dev-sandbox'],
      required: true,
    },
    maskedAadhaar: { type: String },
    verifiedHolderName: { type: String },
    digiLockerRefId: { type: String },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

const DigiLockerSessionModel: Model<DigiLockerSessionDoc> =
  (models.DigiLockerSession as Model<DigiLockerSessionDoc> | undefined) ||
  model<DigiLockerSessionDoc>('DigiLockerSession', digiLockerSessionSchema);

function toBase64Url(input: Buffer): string {
  return input
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function signDigiLockerAadhaarToken(payload: {
  maskedAadhaar: string;
  holderName: string;
  digiLockerRefId: string;
}): string {
  return jwt.sign(
    {
      sub: 'digilocker-ekyc',
      purpose: 'DIGILOCKER_AADHAAR_VERIFIED',
      maskedAadhaar: payload.maskedAadhaar,
      holderName: payload.holderName,
      digiLockerRefId: payload.digiLockerRefId,
    },
    env.JWT_SECRET,
    { expiresIn: '20m', issuer: 'apnabazaar-api' }
  );
}

export function verifyDigiLockerAadhaarToken(token: string): {
  maskedAadhaar: string;
  holderName: string;
  digiLockerRefId: string;
} {
  const claims = jwt.verify(token, env.JWT_SECRET, {
    issuer: 'apnabazaar-api',
  }) as jwt.JwtPayload;

  if (
    claims.purpose !== 'DIGILOCKER_AADHAAR_VERIFIED' ||
    typeof claims.maskedAadhaar !== 'string' ||
    typeof claims.digiLockerRefId !== 'string'
  ) {
    throw new BadRequestError('Invalid DigiLocker Aadhaar verification token');
  }

  return {
    maskedAadhaar: claims.maskedAadhaar,
    holderName:
      typeof claims.holderName === 'string' ? claims.holderName : 'Verified Partner',
    digiLockerRefId: claims.digiLockerRefId,
  };
}

export async function initiateDigiLockerVerification(params: {
  applicantName: string;
}) {
  const stateToken = crypto.randomBytes(18).toString('hex');
  const codeVerifier = toBase64Url(crypto.randomBytes(32));
  const codeChallenge = toBase64Url(
    crypto.createHash('sha256').update(codeVerifier).digest()
  );

  const liveOAuthReady =
    integrationFlags.digiLockerConfigured && env.NODE_ENV !== 'test';

  if (!liveOAuthReady && env.NODE_ENV === 'production') {
    throw new ForbiddenError(
      'DigiLocker OAuth credentials must be configured for production verification'
    );
  }

  const mode: 'live-oauth' | 'dev-sandbox' = liveOAuthReady
    ? 'live-oauth'
    : 'dev-sandbox';

  const session = await DigiLockerSessionModel.create({
    stateToken,
    codeVerifier,
    applicantName: params.applicantName.trim() || 'Delivery Partner',
    status: 'PENDING',
    mode,
    expiresAt: new Date(Date.now() + 15 * 60 * 1000),
  });

  if (mode === 'live-oauth') {
    const redirectUri =
      env.DIGILOCKER_REDIRECT_URI || `${env.API_BASE_URL}/api/v1/auth/digilocker/callback`;
    const query = new URLSearchParams({
      response_type: 'code',
      client_id: env.DIGILOCKER_CLIENT_ID,
      redirect_uri: redirectUri,
      state: stateToken,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
    });

    return {
      sessionId: String(session._id),
      mode,
      status: session.status,
      authorizeUrl: `${env.DIGILOCKER_BASE_URL}/public/oauth2/1/authorize?${query.toString()}`,
    };
  }

  return {
    sessionId: String(session._id),
    mode,
    status: session.status,
    sandboxOtpHint: '123456',
  };
}

export async function completeDigiLockerOAuthCallback(params: {
  code?: string;
  state?: string;
}) {
  if (!params.code || !params.state) {
    throw new BadRequestError('Missing DigiLocker OAuth code or state parameter');
  }

  const session = await DigiLockerSessionModel.findOne({ stateToken: params.state });
  if (!session) {
    throw new NotFoundError('DigiLocker verification session not found');
  }
  if (session.expiresAt.getTime() < Date.now()) {
    throw new BadRequestError('DigiLocker session expired. Restart verification.');
  }

  const redirectUri =
    env.DIGILOCKER_REDIRECT_URI || `${env.API_BASE_URL}/api/v1/auth/digilocker/callback`;

  const tokenRes = await fetch(`${env.DIGILOCKER_BASE_URL}/public/oauth2/2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: params.code,
      client_id: env.DIGILOCKER_CLIENT_ID,
      client_secret: env.DIGILOCKER_CLIENT_SECRET,
      redirect_uri: redirectUri,
      code_verifier: session.codeVerifier,
    }).toString(),
    signal: AbortSignal.timeout(8000),
  });

  if (!tokenRes.ok) {
    session.status = 'FAILED';
    await session.save();
    throw new BadRequestError('Failed to exchange DigiLocker authorization code');
  }

  const tokenPayload = (await tokenRes.json()) as { access_token?: string };
  if (!tokenPayload.access_token) {
    session.status = 'FAILED';
    await session.save();
    throw new BadRequestError('DigiLocker did not issue an access token');
  }

  const eaadhaarRes = await fetch(`${env.DIGILOCKER_BASE_URL}/public/oauth2/3/xml/eaadhaar`, {
    headers: { Authorization: `Bearer ${tokenPayload.access_token}` },
    signal: AbortSignal.timeout(8000),
  });

  if (!eaadhaarRes.ok) {
    session.status = 'FAILED';
    await session.save();
    throw new BadRequestError('Unable to fetch eAadhaar XML from DigiLocker');
  }

  const xmlText = await eaadhaarRes.text();
  const uidMatch = xmlText.match(/uid="([^"]+)"/i);
  const nameMatch = xmlText.match(/<Poi[^>]*\bname="([^"]+)"/i);
  const rawUid = (uidMatch?.[1] ?? '').replace(/\D/g, '');
  const last4 = rawUid.length >= 4 ? rawUid.slice(-4) : '0000';
  const maskedAadhaar = `XXXX-XXXX-${last4}`;
  const holderName = nameMatch?.[1]?.trim() || session.applicantName;
  const digiLockerRefId = `DL-EKYC-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;

  session.status = 'VERIFIED';
  session.maskedAadhaar = maskedAadhaar;
  session.verifiedHolderName = holderName;
  session.digiLockerRefId = digiLockerRefId;
  await session.save();

  return {
    sessionId: String(session._id),
    maskedAadhaar,
    holderName,
    digiLockerRefId,
  };
}

export async function completeDigiLockerSandboxVerification(params: {
  sessionId: string;
  aadhaarNumber: string;
  otp: string;
}) {
  if (env.NODE_ENV === 'production' || integrationFlags.digiLockerConfigured) {
    throw new ForbiddenError('DigiLocker sandbox mode is disabled in this environment');
  }

  const session = await DigiLockerSessionModel.findById(params.sessionId);
  if (!session) {
    throw new NotFoundError('DigiLocker session not found. Start verification again.');
  }
  if (session.expiresAt.getTime() < Date.now()) {
    throw new BadRequestError('DigiLocker session expired. Start verification again.');
  }

  const digits = params.aadhaarNumber.replace(/\D/g, '');
  if (!/^[2-9]\d{11}$/.test(digits)) {
    throw new BadRequestError(
      'Enter a valid 12-digit Aadhaar number (cannot start with 0 or 1)'
    );
  }
  if (params.otp.trim() !== '123456') {
    throw new BadRequestError('Invalid DigiLocker UIDAI sandbox OTP (use 123456)');
  }

  const maskedAadhaar = `XXXX-XXXX-${digits.slice(-4)}`;
  const digiLockerRefId = `DL-SBX-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;

  session.status = 'VERIFIED';
  session.maskedAadhaar = maskedAadhaar;
  session.verifiedHolderName = session.applicantName;
  session.digiLockerRefId = digiLockerRefId;
  await session.save();

  const digiLockerVerificationToken = signDigiLockerAadhaarToken({
    maskedAadhaar,
    holderName: session.applicantName,
    digiLockerRefId,
  });

  return {
    sessionId: String(session._id),
    status: 'VERIFIED' as const,
    mode: session.mode,
    maskedAadhaar,
    verifiedHolderName: session.applicantName,
    digiLockerRefId,
    digiLockerVerificationToken,
  };
}

export async function getDigiLockerSessionStatus(sessionId: string) {
  const session = await DigiLockerSessionModel.findById(sessionId).lean();
  if (!session) {
    throw new NotFoundError('DigiLocker verification session not found');
  }

  if (
    session.status === 'VERIFIED' &&
    session.maskedAadhaar &&
    session.digiLockerRefId
  ) {
    const digiLockerVerificationToken = signDigiLockerAadhaarToken({
      maskedAadhaar: session.maskedAadhaar,
      holderName: session.verifiedHolderName ?? session.applicantName,
      digiLockerRefId: session.digiLockerRefId,
    });
    return {
      sessionId: String(session._id),
      status: session.status,
      mode: session.mode,
      maskedAadhaar: session.maskedAadhaar,
      verifiedHolderName: session.verifiedHolderName ?? session.applicantName,
      digiLockerRefId: session.digiLockerRefId,
      digiLockerVerificationToken,
    };
  }

  return {
    sessionId: String(session._id),
    status: session.status,
    mode: session.mode,
  };
}
