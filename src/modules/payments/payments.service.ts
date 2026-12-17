import crypto from 'node:crypto';
import { env, integrationFlags } from '@/config/env';
import {
  generatePaymentSignature,
  issueRazorpayRefund,
  verifyRazorpayPaymentSignature,
  verifyRazorpayWebhookSignature,
} from '@/integrations/razorpay/razorpayAdapter';
import {
  OrderModel,
  PaymentModel,
  RefundModel,
  ShopOrderModel,
  WebhookEventModel,
} from '@/models';
import { notificationsService } from '@/modules/notifications/notifications.service';
import { ordersService } from '@/modules/orders/orders.service';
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
};
