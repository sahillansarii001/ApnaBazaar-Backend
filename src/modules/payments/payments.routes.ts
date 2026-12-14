import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  authenticate,
  getPrincipal,
  requireRoles,
} from '@/middleware/authMiddleware';
import { validateBody } from '@/middleware/validateMiddleware';
import { paymentsService } from '@/modules/payments/payments.service';
import type { AuthenticatedRequest } from '@/types/api';
import { sendSuccess } from '@/utils/apiResponse';
import { asyncHandler } from '@/utils/asyncHandler';

const verifyPaymentSchema = z.object({
  orderId: z.string().min(1),
  razorpayOrderId: z.string().min(1),
  razorpayPaymentId: z.string().min(1),
  razorpaySignature: z.string().min(1),
});

const sandboxAuthorizeSchema = z.object({
  orderId: z.string().min(1),
});

export const paymentsRouter = Router();

paymentsRouter.post(
  '/webhook',
  asyncHandler(async (req: Request, res: Response) => {
    const rawBody =
      (req as Request & { rawBody?: string }).rawBody ?? JSON.stringify(req.body);
    const signatureHeader = String(req.headers['x-razorpay-signature'] ?? '');
    const eventIdHeader =
      typeof req.headers['x-razorpay-event-id'] === 'string'
        ? req.headers['x-razorpay-event-id']
        : undefined;

    const outcome = await paymentsService.handleRazorpayWebhook({
      rawBody,
      signatureHeader,
      eventIdHeader,
      parsedPayload: req.body as Record<string, unknown>,
    });

    sendSuccess(res, outcome, 'Webhook handled');
  })
);

paymentsRouter.use(authenticate, requireRoles('CUSTOMER'));

paymentsRouter.get(
  '/history',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const payments = await paymentsService.listCustomerPayments(principal.customerId!);
    sendSuccess(res, payments, 'Payment transaction history fetched');
  })
);

paymentsRouter.post(
  '/verify',
  validateBody(verifyPaymentSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof verifyPaymentSchema>;
    const verified = await paymentsService.verifyRazorpaySignatureAndCapture({
      orderId: body.orderId,
      customerId: principal.customerId!,
      actorUserId: principal.userId,
      razorpayOrderId: body.razorpayOrderId,
      razorpayPaymentId: body.razorpayPaymentId,
      razorpaySignature: body.razorpaySignature,
    });
    sendSuccess(res, verified, 'Payment verified and order confirmed');
  })
);

paymentsRouter.post(
  '/sandbox-authorize',
  validateBody(sandboxAuthorizeSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof sandboxAuthorizeSchema>;
    const sandboxProof = await paymentsService.createSandboxTestSignature({
      orderId: body.orderId,
      customerId: principal.customerId!,
    });
    sendSuccess(res, sandboxProof, 'Sandbox Razorpay authorization generated');
  })
);
