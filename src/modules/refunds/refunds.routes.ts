import { Router, type Response } from 'express';
import { z } from 'zod';
import {
  authenticate,
  getPrincipal,
  requireRoles,
} from '@/middleware/authMiddleware';
import { validateBody } from '@/middleware/validateMiddleware';
import { RefundModel } from '@/models';
import { paymentsService } from '@/modules/payments/payments.service';
import { recordAuditEvent } from '@/services/auditService';
import type { AuthenticatedRequest } from '@/types/api';
import { sendCreated, sendSuccess } from '@/utils/apiResponse';
import { asyncHandler } from '@/utils/asyncHandler';

const requestRefundSchema = z.object({
  orderId: z.string().min(1),
  reason: z.string().trim().min(4),
  amount: z.number().positive().optional(),
});

const decisionSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
});

export const refundsRouter = Router();

refundsRouter.use(authenticate);

refundsRouter.get(
  '/',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const filter =
      principal.activeRole === 'SUPER_ADMIN'
        ? {}
        : { customerId: principal.customerId };
    const refunds = await RefundModel.find(filter).sort({ createdAt: -1 }).lean();
    sendSuccess(res, refunds, 'Refund requests fetched');
  })
);

refundsRouter.post(
  '/',
  requireRoles('CUSTOMER'),
  validateBody(requestRefundSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof requestRefundSchema>;
    const created = await paymentsService.requestRefund({
      orderId: body.orderId,
      customerId: principal.customerId!,
      reason: body.reason,
      amount: body.amount,
    });
    sendCreated(res, created, 'Refund request submitted');
  })
);

refundsRouter.patch(
  '/:refundId/decision',
  requireRoles('SUPER_ADMIN'),
  validateBody(decisionSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof decisionSchema>;
    const processed = await paymentsService.processRefundDecision({
      refundId: String(req.params.refundId),
      adminUserId: principal.userId,
      decision: body.decision,
    });
    await recordAuditEvent({
      actorUserId: principal.userId,
      actorRole: 'SUPER_ADMIN',
      action: `REFUND_${body.decision}`,
      resourceType: 'Refund',
      resourceId: String(req.params.refundId),
    });
    sendSuccess(res, processed, `Refund ${body.decision.toLowerCase()}`);
  })
);
