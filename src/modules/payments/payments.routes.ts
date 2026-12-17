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

const checkoutPageVerifySchema = z.object({
  checkoutToken: z.string().min(10),
  razorpayOrderId: z.string().min(1),
  razorpayPaymentId: z.string().min(1),
  razorpaySignature: z.string().min(1),
});

export const paymentsRouter = Router();

paymentsRouter.get(
  '/checkout-page/:orderId',
  asyncHandler(async (req: Request, res: Response) => {
    const token = String(req.query.token ?? '');
    const html = await paymentsService.renderRazorpayCheckoutHtml({
      orderId: String(req.params.orderId),
      checkoutToken: token,
    });
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self' https://checkout.razorpay.com https://api.razorpay.com; script-src 'self' 'unsafe-inline' https://checkout.razorpay.com; style-src 'self' 'unsafe-inline'; frame-src https://api.razorpay.com https://checkout.razorpay.com; connect-src 'self' https://api.razorpay.com https://lumberjack.razorpay.com; img-src 'self' data: https:;"
    );
    res.status(200).type('html').send(html);
  })
);

paymentsRouter.post(
  '/checkout-page/verify',
  validateBody(checkoutPageVerifySchema),
  asyncHandler(async (req: Request, res: Response) => {
    const body = req.body as z.infer<typeof checkoutPageVerifySchema>;
    const verified = await paymentsService.verifyCheckoutSessionAndCapture(body);
    sendSuccess(res, verified, 'Payment verified and order confirmed');
  })
);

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
  '/checkout-session',
  validateBody(sandboxAuthorizeSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof sandboxAuthorizeSchema>;
    const sessionData = await paymentsService.createCheckoutSession({
      orderId: body.orderId,
      customerId: principal.customerId!,
      actorUserId: principal.userId,
    });
    sendSuccess(res, sessionData, 'Razorpay checkout session ready');
  })
);

paymentsRouter.get(
  '/orders/:orderId/status',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const statusPayload = await paymentsService.getOrderPaymentStatus(
      String(req.params.orderId),
      principal.customerId!
    );
    sendSuccess(res, statusPayload, 'Order payment status fetched');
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
