import admin from 'firebase-admin';
import nodemailer from 'nodemailer';
import { env, integrationFlags } from '@/config/env';
import { logger } from '@/config/logger';

let firebaseInitialized = false;

function ensureFirebaseApp(): boolean {
  if (!integrationFlags.firebaseConfigured || env.NODE_ENV === 'test') {
    return false;
  }
  if (!firebaseInitialized && admin.apps.length === 0) {
    admin.initializeApp({
      credential: admin.credential.cert({
        projectId: env.FIREBASE_PROJECT_ID,
        clientEmail: env.FIREBASE_CLIENT_EMAIL,
        privateKey: env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
      }),
    });
    firebaseInitialized = true;
  }
  return true;
}

export interface ChannelDispatchOutcome {
  delivered: boolean;
  providerResponseId?: string;
  failureReason?: string;
}

export async function dispatchPushNotification(params: {
  deviceTokens: string[];
  title: string;
  body: string;
  data?: Record<string, string>;
}): Promise<ChannelDispatchOutcome> {
  if (params.deviceTokens.length === 0) {
    return { delivered: false, failureReason: 'NO_REGISTERED_DEVICE_TOKENS' };
  }
  if (!ensureFirebaseApp()) {
    return { delivered: false, failureReason: 'FIREBASE_NOT_CONFIGURED' };
  }

  try {
    const response = await admin.messaging().sendEachForMulticast({
      tokens: params.deviceTokens,
      notification: { title: params.title, body: params.body },
      data: params.data,
    });
    if (response.successCount > 0) {
      return { delivered: true, providerResponseId: `fcm-batch-${response.successCount}` };
    }
    return {
      delivered: false,
      failureReason: response.responses[0]?.error?.message ?? 'FCM_SEND_FAILED',
    };
  } catch (error) {
    logger.error({ err: error }, 'FCM push dispatch failed');
    return {
      delivered: false,
      failureReason: error instanceof Error ? error.message : 'FCM_EXCEPTION',
    };
  }
}

export async function dispatchEmailNotification(params: {
  toEmail?: string | null;
  subject: string;
  textBody: string;
}): Promise<ChannelDispatchOutcome> {
  if (!params.toEmail) {
    return { delivered: false, failureReason: 'MISSING_RECIPIENT_EMAIL' };
  }
  if (!integrationFlags.emailConfigured || env.NODE_ENV === 'test') {
    return { delivered: false, failureReason: 'SMTP_NOT_CONFIGURED' };
  }

  try {
    const transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
    });
    const info = await transporter.sendMail({
      from: env.SMTP_FROM,
      to: params.toEmail,
      subject: params.subject,
      text: params.textBody,
    });
    return { delivered: true, providerResponseId: info.messageId };
  } catch (error) {
    return {
      delivered: false,
      failureReason: error instanceof Error ? error.message : 'SMTP_SEND_FAILED',
    };
  }
}

export async function dispatchSmsOrWhatsApp(params: {
  phone: string;
  message: string;
  channel: 'SMS' | 'WHATSAPP';
}): Promise<ChannelDispatchOutcome> {
  const configured =
    params.channel === 'WHATSAPP'
      ? integrationFlags.whatsappConfigured
      : integrationFlags.smsConfigured;

  if (!configured || env.NODE_ENV === 'test') {
    return {
      delivered: false,
      failureReason:
        params.channel === 'WHATSAPP' ? 'WHATSAPP_NOT_CONFIGURED' : 'SMS_NOT_CONFIGURED',
    };
  }

  const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`;
  const fromValue =
    params.channel === 'WHATSAPP'
      ? `whatsapp:${env.TWILIO_WHATSAPP_NUMBER}`
      : env.TWILIO_PHONE_NUMBER;
  const toValue =
    params.channel === 'WHATSAPP' ? `whatsapp:${params.phone}` : params.phone;

  const formBody = new URLSearchParams({
    From: fromValue,
    To: toValue,
    Body: params.message,
  });

  const authHeader = Buffer.from(
    `${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`
  ).toString('base64');

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${authHeader}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: formBody.toString(),
  });

  if (!response.ok) {
    return { delivered: false, failureReason: `TWILIO_HTTP_${response.status}` };
  }

  const jsonBody = (await response.json()) as { sid?: string };
  return { delivered: true, providerResponseId: jsonBody.sid };
}
