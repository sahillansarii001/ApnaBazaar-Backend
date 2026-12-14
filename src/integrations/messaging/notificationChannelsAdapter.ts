import admin from 'firebase-admin';
import { Resend } from 'resend';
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
  htmlBody?: string;
}): Promise<ChannelDispatchOutcome> {
  if (!params.toEmail) {
    return { delivered: false, failureReason: 'MISSING_RECIPIENT_EMAIL' };
  }
  if (!integrationFlags.emailConfigured || env.NODE_ENV === 'test') {
    return { delivered: false, failureReason: 'RESEND_NOT_CONFIGURED' };
  }

  try {
    const resend = new Resend(env.RESEND_API_KEY);
    const { data, error } = await resend.emails.send({
      from: env.RESEND_FROM_EMAIL,
      to: params.toEmail,
      subject: params.subject,
      text: params.textBody,
      ...(params.htmlBody ? { html: params.htmlBody } : {}),
    });

    if (error) {
      return {
        delivered: false,
        failureReason: error.message || 'RESEND_API_ERROR',
      };
    }

    return {
      delivered: true,
      providerResponseId: data?.id,
    };
  } catch (error) {
    logger.error({ err: error }, 'Resend email dispatch failed');
    return {
      delivered: false,
      failureReason: error instanceof Error ? error.message : 'RESEND_SEND_FAILED',
    };
  }
}
