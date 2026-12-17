import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env, integrationFlags } from '@/config/env';
import {
  generatePaymentSignature,
  issueRazorpayRefund,
  verifyRazorpayPaymentSignature,
  verifyRazorpayWebhookSignature,
} from '@/integrations/razorpay/razorpayAdapter';
import {
  CustomerModel,
  OrderModel,
  PaymentModel,
  RefundModel,
  ShopOrderModel,
  UserModel,
  UserProfileModel,
  WebhookEventModel,
} from '@/models';
import { notificationsService } from '@/modules/notifications/notifications.service';
import { ordersService } from '@/modules/orders/orders.service';
import { toPaise } from '@/utils/money';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '@/utils/errors';

export const paymentsService = {
  async verifyRazorpaySignatureAndCapture(params: {
    orderId: string;
    customerId: string;
    actorUserId: string;
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  }) {
    const order = await OrderModel.findOne({
      _id: params.orderId,
      customerId: params.customerId,
    });
    if (!order) throw new NotFoundError('Order not found');

    const payment = await PaymentModel.findOne({
      orderId: order._id,
      razorpayOrderId: params.razorpayOrderId,
    });
    if (!payment) {
      throw new NotFoundError('Payment record matching Razorpay order ID not found');
    }

    if (payment.status === 'CAPTURED') {
      return {
        order: order.toObject(),
        payment: payment.toObject(),
        idempotentReplay: true,
      };
    }

    const signatureValid = verifyRazorpayPaymentSignature({
      razorpayOrderId: params.razorpayOrderId,
      razorpayPaymentId: params.razorpayPaymentId,
      razorpaySignature: params.razorpaySignature,
    });

    if (!signatureValid) {
      payment.status = 'FAILED';
      payment.failureReason = 'INVALID_HMAC_SIGNATURE';
      await payment.save();
      throw new UnauthorizedError('Razorpay payment signature verification failed');
    }

    payment.status = 'CAPTURED';
    payment.razorpayPaymentId = params.razorpayPaymentId;
    payment.razorpaySignature = params.razorpaySignature;
    payment.capturedAt = new Date();
    await payment.save();

    order.paymentStatus = 'CAPTURED';
    await order.save();

    await ordersService.confirmAndProvisionOrder({
      orderId: String(order._id),
      actorUserId: params.actorUserId,
    });

    await notificationsService.createAndQueue({
      userId: params.actorUserId,
      title: `Payment Successful • ${order.orderNumber}`,
      body: `₹${payment.amount} verified via Razorpay (${order.paymentMethod}).`,
      category: 'PAYMENT_CONFIRMED',
    });

    return {
      order: await OrderModel.findById(order._id).lean(),
      payment: payment.toObject(),
      idempotentReplay: false,
    };
  },

  async createSandboxTestSignature(params: {
    orderId: string;
    customerId: string;
  }) {
    if (
      env.NODE_ENV === 'production' ||
      (integrationFlags.razorpayConfigured && env.NODE_ENV !== 'test')
    ) {
      throw new ForbiddenError(
        'Sandbox signature helper is disabled when live Razorpay keys are configured'
      );
    }

    const payment = await PaymentModel.findOne({
      orderId: params.orderId,
      customerId: params.customerId,
    }).lean();
    if (!payment || !payment.razorpayOrderId) {
      throw new NotFoundError('Pending Razorpay order not found');
    }

    const razorpayPaymentId = `pay_sbx_${crypto.randomBytes(6).toString('hex')}`;
    const razorpaySignature = generatePaymentSignature(
      payment.razorpayOrderId,
      razorpayPaymentId
    );

    return {
      razorpayOrderId: payment.razorpayOrderId,
      razorpayPaymentId,
      razorpaySignature,
    };
  },

  async handleRazorpayWebhook(params: {
    rawBody: string;
    signatureHeader: string;
    eventIdHeader?: string;
    parsedPayload: Record<string, unknown>;
  }) {
    if (!params.signatureHeader) {
      throw new UnauthorizedError('Missing x-razorpay-signature header');
    }

    const valid = verifyRazorpayWebhookSignature(params.rawBody, params.signatureHeader);
    if (!valid) {
      throw new UnauthorizedError('Invalid webhook signature');
    }

    const eventType = String(params.parsedPayload.event ?? 'unknown');
    const providerEventId =
      params.eventIdHeader ||
      crypto.createHash('sha256').update(params.rawBody).digest('hex');

    const duplicate = await WebhookEventModel.findOne({ providerEventId }).lean();
    if (duplicate) {
      return { processed: false, duplicateCallback: true };
    }

    await WebhookEventModel.create({
      provider: 'RAZORPAY',
      providerEventId,
      eventType,
      payloadJson: params.parsedPayload,
    });

    const payloadObj = params.parsedPayload.payload as
      | {
          payment?: {
            entity?: { id?: string; order_id?: string; error_description?: string };
          };
        }
      | undefined;

    const paymentEntity = payloadObj?.payment?.entity;
    if (paymentEntity?.order_id) {
      const payment = await PaymentModel.findOne({
        razorpayOrderId: paymentEntity.order_id,
      });

      if (payment) {
        if (eventType === 'payment.captured' && payment.status !== 'CAPTURED') {
          payment.status = 'CAPTURED';
          payment.razorpayPaymentId = paymentEntity.id;
          payment.capturedAt = new Date();
          await payment.save();

          await OrderModel.findByIdAndUpdate(payment.orderId, {
            $set: { paymentStatus: 'CAPTURED' },
          });
          await ordersService.confirmAndProvisionOrder({
            orderId: String(payment.orderId),
            actorUserId: String(payment.customerId),
          });
        } else if (eventType === 'payment.failed') {
          payment.status = 'FAILED';
          payment.failureReason =
            paymentEntity.error_description ?? 'GATEWAY_PAYMENT_FAILED';
          await payment.save();

          await OrderModel.findByIdAndUpdate(payment.orderId, {
            $set: { paymentStatus: 'FAILED', overallStatus: 'FAILED' },
          });
        }
      }
    }

    return { processed: true, duplicateCallback: false };
  },

  async listCustomerPayments(customerId: string) {
    return PaymentModel.find({ customerId }).sort({ createdAt: -1 }).lean();
  },

  async requestRefund(params: {
    orderId: string;
    customerId: string;
    reason: string;
    amount?: number;
  }) {
    const order = await OrderModel.findOne({
      _id: params.orderId,
      customerId: params.customerId,
    });
    if (!order) throw new NotFoundError('Order not found');

    const payment = await PaymentModel.findOne({
      orderId: order._id,
      status: { $in: ['CAPTURED', 'PARTIALLY_REFUNDED'] },
    }).lean();
    if (!payment) {
      throw new BadRequestError('No captured payment found to refund for this order');
    }

    const requestedAmount = params.amount ?? order.payableTotal;
    if (requestedAmount <= 0 || requestedAmount > payment.amount) {
      throw new BadRequestError('Invalid refund amount requested');
    }

    const refund = await RefundModel.create({
      orderId: order._id,
      paymentId: payment._id,
      customerId: params.customerId,
      amount: requestedAmount,
      reason: params.reason,
      status: 'REQUESTED',
    });

    order.overallStatus = 'REFUND_PENDING';
    await order.save();
    await ShopOrderModel.updateMany(
      { orderId: order._id },
      { $set: { status: 'REFUND_PENDING' } }
    );

    return refund;
  },

  async processRefundDecision(params: {
    refundId: string;
    adminUserId: string;
    decision: 'APPROVED' | 'REJECTED';
  }) {
    const refund = await RefundModel.findById(params.refundId);
    if (!refund) throw new NotFoundError('Refund request not found');
    if (refund.status !== 'REQUESTED') {
      throw new BadRequestError(`Refund already in state ${refund.status}`);
    }

    if (params.decision === 'REJECTED') {
      refund.status = 'REJECTED';
      refund.reviewedById = params.adminUserId as never;
      await refund.save();
      return refund.toObject();
    }

    const payment = await PaymentModel.findById(refund.paymentId);
    if (!payment || !payment.razorpayPaymentId) {
      refund.status = 'PROCESSED';
      refund.reviewedById = params.adminUserId as never;
      refund.processedAt = new Date();
      await refund.save();
    } else {
      const gatewayRefund = await issueRazorpayRefund({
        razorpayPaymentId: payment.razorpayPaymentId,
        amountRupees: refund.amount,
        notes: { refundId: String(refund._id) },
      });
      refund.razorpayRefundId = gatewayRefund.refundId;
      refund.status = 'PROCESSED';
      refund.reviewedById = params.adminUserId as never;
      refund.processedAt = new Date();
      await refund.save();

      payment.status =
        refund.amount >= payment.amount ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
      await payment.save();
    }

    await OrderModel.findByIdAndUpdate(refund.orderId, {
      $set: {
        paymentStatus: 'REFUNDED',
        overallStatus: 'REFUNDED',
      },
    });
    await ShopOrderModel.updateMany(
      { orderId: refund.orderId },
      { $set: { status: 'REFUNDED' } }
    );

    return refund.toObject();
  },

  async getOrderPaymentStatus(orderId: string, customerId: string) {
    const order = await OrderModel.findOne({ _id: orderId, customerId }).lean();
    if (!order) throw new NotFoundError('Order not found');
    const payment = await PaymentModel.findOne({ orderId: order._id }).lean();
    return {
      orderId: String(order._id),
      orderNumber: order.orderNumber,
      payableTotal: order.payableTotal,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      overallStatus: order.overallStatus,
      razorpayOrderId: payment?.razorpayOrderId,
      razorpayPaymentId: payment?.razorpayPaymentId,
    };
  },

  async createCheckoutSession(params: {
    orderId: string;
    customerId: string;
    actorUserId: string;
  }) {
    const order = await OrderModel.findOne({
      _id: params.orderId,
      customerId: params.customerId,
    }).lean();
    if (!order) throw new NotFoundError('Order not found');
    if (order.paymentStatus === 'CAPTURED') {
      return {
        alreadyCaptured: true,
        orderId: String(order._id),
        orderNumber: order.orderNumber,
      };
    }

    const payment = await PaymentModel.findOne({ orderId: order._id }).lean();
    if (!payment?.razorpayOrderId) {
      throw new BadRequestError('Razorpay order ID not initialized for this order');
    }

    const checkoutToken = jwt.sign(
      {
        sub: params.actorUserId,
        purpose: 'RAZORPAY_CHECKOUT_WEB',
        orderId: String(order._id),
        customerId: params.customerId,
        razorpayOrderId: payment.razorpayOrderId,
      },
      env.JWT_SECRET,
      { expiresIn: '20m', issuer: 'apnabazaar-api' }
    );

    return {
      alreadyCaptured: false,
      orderId: String(order._id),
      orderNumber: order.orderNumber,
      checkoutToken,
      checkoutPath: `/payments/checkout-page/${String(order._id)}?token=${encodeURIComponent(checkoutToken)}`,
      keyId: env.RAZORPAY_KEY_ID || 'rzp_test_sandbox',
      razorpayOrderId: payment.razorpayOrderId,
      amountPaise: toPaise(order.payableTotal),
      currency: 'INR',
    };
  },

  async renderRazorpayCheckoutHtml(params: { orderId: string; checkoutToken: string }) {
    let claims: jwt.JwtPayload;
    try {
      claims = jwt.verify(params.checkoutToken, env.JWT_SECRET, {
        issuer: 'apnabazaar-api',
      }) as jwt.JwtPayload;
    } catch {
      throw new UnauthorizedError('Checkout payment link expired. Return to the app and retry.');
    }

    if (
      claims.purpose !== 'RAZORPAY_CHECKOUT_WEB' ||
      claims.orderId !== params.orderId
    ) {
      throw new UnauthorizedError('Invalid checkout payment token');
    }

    const order = await OrderModel.findById(params.orderId).lean();
    const payment = order ? await PaymentModel.findOne({ orderId: order._id }).lean() : null;
    if (!order || !payment?.razorpayOrderId) {
      throw new NotFoundError('Pending payment order not found');
    }

    if (order.paymentStatus === 'CAPTURED') {
      return `<!doctype html><html><body style="font-family:sans-serif;padding:32px;text-align:center;background:#f7faf8;color:#111;"><h2 style="color:#176B45;">Payment Already Verified</h2><p>Order ${order.orderNumber} is already confirmed. You can close this window and return to Apna बाजार.</p></body></html>`;
    }

    const customer = await CustomerModel.findById(order.customerId).lean();
    const [user, profile] = customer
      ? await Promise.all([
          UserModel.findById(customer.userId).lean(),
          UserProfileModel.findOne({ userId: customer.userId }).lean(),
        ])
      : [null, null];

    const configJson = JSON.stringify({
      key: env.RAZORPAY_KEY_ID,
      amount: toPaise(order.payableTotal),
      currency: 'INR',
      name: 'Apna बाजार',
      description: `Order ${order.orderNumber} • Har Zaroorat Ka Ek Bazaar`,
      orderId: payment.razorpayOrderId,
      internalOrderId: String(order._id),
      orderNumber: order.orderNumber,
      checkoutToken: params.checkoutToken,
      prefill: {
        name: profile?.fullName ?? 'Apna Bazaar Customer',
        email: user?.email ?? '',
        contact: user?.phone ?? '',
      },
    });

    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Apna बाजार • Razorpay Checkout</title>
  <script src="https://checkout.razorpay.com/v1/checkout.js"></script>
</head>
<body style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;background:#f4f8f5;color:#111827;margin:0;padding:24px;display:flex;justify-content:center;align-items:center;min-height:90vh;">
  <div style="max-width:420px;width:100%;background:#fff;border-radius:16px;padding:24px;box-shadow:0 8px 24px rgba(0,0,0,0.08);text-align:center;">
    <h2 style="margin:0 0 8px;color:#176B45;">Apna बाजार Checkout</h2>
    <p id="status" style="color:#4b5563;font-size:14px;line-height:1.5;">Opening Razorpay Test Checkout for order ${order.orderNumber} (₹${order.payableTotal})...</p>
    <button id="payBtn" style="margin-top:16px;background:#176B45;color:#fff;border:0;border-radius:10px;padding:12px 20px;font-size:15px;font-weight:600;cursor:pointer;width:100%;">Pay ₹${order.payableTotal} Now</button>
  </div>
  <script>
    const cfg = ${configJson};
    const statusEl = document.getElementById('status');
    const payBtn = document.getElementById('payBtn');

    function launchRazorpay() {
      if (typeof Razorpay === 'undefined') {
        statusEl.textContent = 'Unable to load Razorpay script. Check your internet connection and tap Retry.';
        payBtn.textContent = 'Retry Razorpay Checkout';
        return;
      }
      const rzp = new Razorpay({
        key: cfg.key,
        amount: cfg.amount,
        currency: cfg.currency,
        name: cfg.name,
        description: cfg.description,
        order_id: cfg.orderId,
        prefill: cfg.prefill,
        theme: { color: '#176B45' },
        handler: async function (response) {
          statusEl.textContent = 'Verifying payment signature with Apna बाजार...';
          payBtn.disabled = true;
          try {
            const verifyRes = await fetch('/api/v1/payments/checkout-page/verify', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                checkoutToken: cfg.checkoutToken,
                razorpayOrderId: response.razorpay_order_id,
                razorpayPaymentId: response.razorpay_payment_id,
                razorpaySignature: response.razorpay_signature
              })
            });
            const data = await verifyRes.json();
            if (verifyRes.ok && data.success) {
              statusEl.textContent = 'Payment Confirmed! Order ' + cfg.orderNumber + ' is sent to the shop. Return to the Apna बाजार app.';
              payBtn.style.display = 'none';
              if (window.opener) {
                window.opener.postMessage({ type: 'APNA_BAZAAR_PAYMENT_VERIFIED', orderId: cfg.internalOrderId }, '*');
                setTimeout(() => window.close(), 1200);
              }
            } else {
              statusEl.textContent = (data && data.message) || 'Signature verification failed.';
              payBtn.disabled = false;
            }
          } catch (err) {
            statusEl.textContent = 'Verification request failed. Return to app and tap Check Status.';
            payBtn.disabled = false;
          }
        },
        modal: {
          ondismiss: function () {
            statusEl.textContent = 'Payment modal closed before completion. Tap below to retry, or return to app to cancel or use Cash on Delivery.';
          }
        }
      });
      rzp.open();
    }

    payBtn.addEventListener('click', launchRazorpay);
    window.addEventListener('load', launchRazorpay);
  </script>
</body>
</html>`;
  },

  async verifyCheckoutSessionAndCapture(params: {
    checkoutToken: string;
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  }) {
    let claims: jwt.JwtPayload;
    try {
      claims = jwt.verify(params.checkoutToken, env.JWT_SECRET, {
        issuer: 'apnabazaar-api',
      }) as jwt.JwtPayload;
    } catch {
      throw new UnauthorizedError('Checkout payment session expired');
    }

    if (
      claims.purpose !== 'RAZORPAY_CHECKOUT_WEB' ||
      typeof claims.orderId !== 'string' ||
      typeof claims.customerId !== 'string' ||
      typeof claims.sub !== 'string'
    ) {
      throw new UnauthorizedError('Invalid checkout payment session token');
    }

    return this.verifyRazorpaySignatureAndCapture({
      orderId: claims.orderId,
      customerId: claims.customerId,
      actorUserId: claims.sub,
      razorpayOrderId: params.razorpayOrderId,
      razorpayPaymentId: params.razorpayPaymentId,
      razorpaySignature: params.razorpaySignature,
    });
  },
};
