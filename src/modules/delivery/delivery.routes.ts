import { Router, type Response } from 'express';
import { z } from 'zod';
import {
  authenticate,
  getPrincipal,
  requireApprovedPartnerAccount,
  requireRoles,
} from '@/middleware/authMiddleware';
import { validateBody } from '@/middleware/validateMiddleware';
import { deliveryService } from '@/modules/delivery/delivery.service';
import type { AuthenticatedRequest } from '@/types/api';
import { sendCreated, sendSuccess } from '@/utils/apiResponse';
import { asyncHandler } from '@/utils/asyncHandler';

const dutyStatusSchema = z.object({
  isOnline: z.boolean(),
});

const locationUpdateSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

const documentSchema = z.object({
  documentType: z.enum(['DRIVING_LICENSE', 'VEHICLE_RC', 'AADHAAR_PAN']),
  referenceNumber: z.string().trim().min(4),
  privateAssetKey: z.string().trim().min(4),
});

const completeSchema = z.object({
  handoverQrToken: z.string().optional(),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
});

export const deliveryRouter = Router();

deliveryRouter.use(
  authenticate,
  requireRoles('DELIVERY_PARTNER'),
  requireApprovedPartnerAccount
);

deliveryRouter.get(
  '/workspace',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const snapshot = await deliveryService.getWorkspaceSnapshot(
      principal.deliveryPartnerId!
    );
    sendSuccess(res, snapshot, 'Delivery partner workspace fetched');
  })
);

deliveryRouter.patch(
  '/duty-status',
  validateBody(dutyStatusSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof dutyStatusSchema>;
    const updated = await deliveryService.setDutyStatus(
      principal.deliveryPartnerId!,
      body.isOnline
    );
    sendSuccess(res, updated, 'Duty status updated');
  })
);

deliveryRouter.post(
  '/location',
  validateBody(locationUpdateSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof locationUpdateSchema>;
    const updated = await deliveryService.updateLocation({
      partnerId: principal.deliveryPartnerId!,
      latitude: body.latitude,
      longitude: body.longitude,
    });
    sendSuccess(res, updated, 'Location updated');
  })
);

deliveryRouter.post(
  '/documents',
  validateBody(documentSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof documentSchema>;
    const created = await deliveryService.submitVerificationDocument({
      partnerId: principal.deliveryPartnerId!,
      ...body,
    });
    sendCreated(res, created, 'Verification document submitted');
  })
);

deliveryRouter.post(
  '/assignments/:assignmentId/accept',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const claimed = await deliveryService.acceptAssignment({
      assignmentId: String(req.params.assignmentId),
      partnerId: principal.deliveryPartnerId!,
      actorUserId: principal.userId,
    });
    sendSuccess(res, claimed, 'Assignment accepted');
  })
);

deliveryRouter.post(
  '/assignments/:assignmentId/reject',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const rejected = await deliveryService.rejectAssignment({
      assignmentId: String(req.params.assignmentId),
      partnerId: principal.deliveryPartnerId!,
      actorUserId: principal.userId,
    });
    sendSuccess(res, rejected, 'Assignment rejected');
  })
);

deliveryRouter.post(
  '/assignments/:assignmentId/out-for-delivery',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const updated = await deliveryService.startOutForDelivery({
      assignmentId: String(req.params.assignmentId),
      partnerId: principal.deliveryPartnerId!,
      actorUserId: principal.userId,
    });
    sendSuccess(res, updated, 'Order marked Out for Delivery');
  })
);

deliveryRouter.post(
  '/assignments/:assignmentId/complete',
  validateBody(completeSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof completeSchema>;
    const completed = await deliveryService.completeDelivery({
      assignmentId: String(req.params.assignmentId),
      partnerId: principal.deliveryPartnerId!,
      actorUserId: principal.userId,
      ...body,
    });
    sendSuccess(res, completed, 'Delivery marked completed');
  })
);

deliveryRouter.post(
  '/payouts/withdraw',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const entry = await deliveryService.requestPartnerPayout(
      principal.deliveryPartnerId!
    );
    sendSuccess(res, entry, 'Delivery partner withdrawal recorded');
  })
);
