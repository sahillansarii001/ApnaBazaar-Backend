import { Router, type Response } from 'express';
import { z } from 'zod';
import {
  authenticate,
  getPrincipal,
  requireApprovedPartnerAccount,
  requireRoles,
} from '@/middleware/authMiddleware';
import { validateBody } from '@/middleware/validateMiddleware';
import { qrService } from '@/modules/qr/qr.service';
import type { AuthenticatedRequest } from '@/types/api';
import { sendSuccess } from '@/utils/apiResponse';
import { asyncHandler } from '@/utils/asyncHandler';

const issuePackageQrSchema = z.object({
  purpose: z.enum(['PICKUP', 'HANDOVER']),
});

const verifyQrSchema = z.object({
  token: z.string().trim().min(10),
  purpose: z.enum(['PICKUP', 'HANDOVER']),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
});

export const qrRouter = Router();

qrRouter.use(authenticate, requireApprovedPartnerAccount);

qrRouter.post(
  '/package/:packageId/issue',
  validateBody(issuePackageQrSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof issuePackageQrSchema>;
    const issued = await qrService.issueFreshPackageToken({
      packageId: String(req.params.packageId),
      purpose: body.purpose,
      actorUserId: principal.userId,
      actorRole: principal.activeRole,
      customerId: principal.customerId,
      vendorId: principal.vendorId,
      deliveryPartnerId: principal.deliveryPartnerId,
    });
    sendSuccess(res, issued, 'Signed QR token issued');
  })
);

qrRouter.post(
  '/verify',
  requireRoles('DELIVERY_PARTNER', 'SUPER_ADMIN'),
  validateBody(verifyQrSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof verifyQrSchema>;
    const verification = await qrService.verifyScannedQrToken({
      rawToken: body.token,
      purpose: body.purpose,
      scannerUserId: principal.userId,
      scannerRole: principal.activeRole,
      deliveryPartnerId: principal.deliveryPartnerId,
      latitude: body.latitude,
      longitude: body.longitude,
    });
    sendSuccess(res, verification, 'Package QR verified');
  })
);

qrRouter.get(
  '/package/:packageId/history',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const history = await qrService.getScanHistoryForPackage(
      String(req.params.packageId)
    );
    sendSuccess(res, history, 'Package QR scan history fetched');
  })
);
