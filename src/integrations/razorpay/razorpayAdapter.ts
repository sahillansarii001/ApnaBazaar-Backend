import crypto from 'node:crypto';
import Razorpay from 'razorpay';
import { env, integrationFlags } from '@/config/env';
import { toPaise } from '@/utils/money';

let razorpayClient: Razorpay | null = null;

function getRazorpayClient(): Razorpay | null {
  if (!integrationFlags.razorpayConfigured) {
    return null;
  }
  if (!razorpayClient) {
    razorpayClient = new Razorpay({
      key_id: env.RAZORPAY_KEY_ID,
      key_secret: env.RAZORPAY_KEY_SECRET,
    });
  }
  return razorpayClient;
}

export interface CreatedGatewayOrder {
  gatewayOrderId: string;
  amountPaise: number;
  currency: string;
  keyId: string;
  mode: 'live' | 'sandbox';
}

export async function createRazorpayPaymentOrder(params: {
  amountRupees: number;
  receipt: string;
  notes?: Record<string, string>;
}): Promise<CreatedGatewayOrder> {
  const amountPaise = toPaise(params.amountRupees);
  const client = getRazorpayClient();

  if (client && env.NODE_ENV !== 'test') {
    const order = await client.orders.create({
      amount: amountPaise,
      currency: 'INR',
      receipt: params.receipt,
      notes: params.notes,
    });

    return {
      gatewayOrderId: order.id,
      amountPaise: Number(order.amount),
      currency: order.currency,
      keyId: env.RAZORPAY_KEY_ID,
      mode: 'live',
    };
  }

  return {
    gatewayOrderId: `order_sbx_${crypto.randomBytes(8).toString('hex')}`,
    amountPaise,
    currency: 'INR',
    keyId: env.RAZORPAY_KEY_ID || 'rzp_test_sandbox',
    mode: 'sandbox',
  };
}

function getEffectiveSigningSecret(): string {
  return env.RAZORPAY_KEY_SECRET || env.JWT_SECRET;
}

export function generatePaymentSignature(
  razorpayOrderId: string,
  razorpayPaymentId: string
): string {
  return crypto
    .createHmac('sha256', getEffectiveSigningSecret())
    .update(`${razorpayOrderId}|${razorpayPaymentId}`)
    .digest('hex');
}

export function verifyRazorpayPaymentSignature(params: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}): boolean {
  const expected = generatePaymentSignature(
    params.razorpayOrderId,
    params.razorpayPaymentId
  );

  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(params.razorpaySignature, 'utf8');
  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

export function verifyRazorpayWebhookSignature(
  rawBody: string,
  headerSignature: string
): boolean {
  const secret = env.RAZORPAY_WEBHOOK_SECRET || getEffectiveSigningSecret();
  const expected = crypto
    .createHmac('sha256', secret)
    .update(rawBody)
    .digest('hex');

  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(headerSignature, 'utf8');
  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

export async function issueRazorpayRefund(params: {
  razorpayPaymentId: string;
  amountRupees: number;
  notes?: Record<string, string>;
}): Promise<{ refundId: string; mode: 'live' | 'sandbox' }> {
  const client = getRazorpayClient();
  if (client && env.NODE_ENV !== 'test') {
    const refund = await client.payments.refund(params.razorpayPaymentId, {
      amount: toPaise(params.amountRupees),
      notes: params.notes,
    });
    return { refundId: refund.id, mode: 'live' };
  }

  return {
    refundId: `rfnd_sbx_${crypto.randomBytes(8).toString('hex')}`,
    mode: 'sandbox',
  };
}
