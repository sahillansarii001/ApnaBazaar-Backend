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

function normalizeWhatsAppPhone(rawPhone: string): string {
  const digits = rawPhone.replace(/\D/g, '');
  if (digits.length === 10) {
    return `91${digits}`;
  }
  return digits;
}

async function postWhatsAppCloudPayload(
  payload: Record<string, unknown>
): Promise<ChannelDispatchOutcome> {
  if (!integrationFlags.whatsappConfigured || env.NODE_ENV === 'test') {
    return { delivered: false, failureReason: 'WHATSAPP_NOT_CONFIGURED' };
  }

  try {
    const endpoint = `https://graph.facebook.com/${env.WHATSAPP_API_VERSION}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });

    const body = (await response.json().catch(() => null)) as
      | {
          messages?: Array<{ id?: string }>;
          error?: { message?: string; code?: number };
        }
      | null;

    if (!response.ok) {
      const reason = body?.error?.message ?? `WHATSAPP_HTTP_${response.status}`;
      logger.warn({ status: response.status, reason }, 'WhatsApp Cloud API returned error');
      return { delivered: false, failureReason: reason };
    }

    return {
      delivered: true,
      providerResponseId: body?.messages?.[0]?.id,
    };
  } catch (error) {
    logger.error({ err: error }, 'WhatsApp Cloud API request failed');
    return {
      delivered: false,
      failureReason: error instanceof Error ? error.message : 'WHATSAPP_SEND_FAILED',
    };
  }
}

export async function dispatchWhatsAppMessage(params: {
  toPhone?: string | null;
  textBody: string;
}): Promise<ChannelDispatchOutcome> {
  if (!params.toPhone) {
    return { delivered: false, failureReason: 'MISSING_RECIPIENT_PHONE' };
  }
  const recipient = normalizeWhatsAppPhone(params.toPhone);
  if (recipient.length < 10) {
    return { delivered: false, failureReason: 'INVALID_WHATSAPP_PHONE' };
  }

  return postWhatsAppCloudPayload({
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: recipient,
    type: 'text',
    text: {
      preview_url: false,
      body: params.textBody,
    },
  });
}

export async function dispatchWhatsAppOtp(params: {
  toPhone?: string | null;
  otpCode: string;
  recipientName?: string;
  validMinutes?: number;
}): Promise<ChannelDispatchOutcome> {
  if (!params.toPhone) {
    return { delivered: false, failureReason: 'MISSING_RECIPIENT_PHONE' };
  }
  const recipient = normalizeWhatsAppPhone(params.toPhone);
  if (recipient.length < 10) {
    return { delivered: false, failureReason: 'INVALID_WHATSAPP_PHONE' };
  }

  if (env.WHATSAPP_OTP_TEMPLATE_NAME) {
    const components: Array<Record<string, unknown>> = [
      {
        type: 'body',
        parameters: [{ type: 'text', text: params.otpCode }],
      },
    ];
    if (env.WHATSAPP_OTP_TEMPLATE_INCLUDE_BUTTON) {
      components.push({
        type: 'button',
        sub_type: 'url',
        index: '0',
        parameters: [{ type: 'text', text: params.otpCode }],
      });
    }

    return postWhatsAppCloudPayload({
      messaging_product: 'whatsapp',
      to: recipient,
      type: 'template',
      template: {
        name: env.WHATSAPP_OTP_TEMPLATE_NAME,
        language: { code: env.WHATSAPP_OTP_TEMPLATE_LANG },
        components,
      },
    });
  }

  const greetingName = params.recipientName?.trim() || 'Shopper';
  const validMins = params.validMinutes ?? 10;
  return dispatchWhatsAppMessage({
    toPhone: recipient,
    textBody: `Hi ${greetingName}, your Apna बाजार WhatsApp verification OTP is *${params.otpCode}*. Valid for ${validMins} minutes. Do not share this code with anyone.`,
  });
}
