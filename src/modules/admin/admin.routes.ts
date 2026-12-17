import { Router, type Response } from 'express';
import { z } from 'zod';
import {
  authenticate,
  getPrincipal,
  requireRoles,
} from '@/middleware/authMiddleware';
import { validateBody } from '@/middleware/validateMiddleware';
import { PlatformSettingModel, ServiceAreaModel, ShopModel } from '@/models';
import { adminService } from '@/modules/admin/admin.service';
import { recordAuditEvent } from '@/services/auditService';
import { profileDetailsUpdateSchema } from '@/services/userProfileService';
import type { AuthenticatedRequest } from '@/types/api';
import { sendCreated, sendSuccess } from '@/utils/apiResponse';
import { asyncHandler } from '@/utils/asyncHandler';
import { NotFoundError } from '@/utils/errors';

const vendorDecisionSchema = z.object({
  decision: z.enum(['approved', 'rejected', 'docs-requested']),
  reviewNote: z.string().trim().optional(),
});

const bulkVendorDecisionSchema = z.object({
  vendorIds: z.array(z.string().min(1)).min(1),
  decision: z.enum(['approved', 'rejected', 'docs-requested']),
});

const bulkPayoutProcessSchema = z.object({
  payoutIds: z.array(z.string().min(1)).min(1),
});

const customerStatusSchema = z.object({
  status: z.enum(['active', 'blocked']),
});

const resetUserPasswordSchema = z.object({
  newPassword: z.string().min(6).max(128),
});

const deliveryDecisionSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED', 'DOCS_REQUESTED']),
});

const buildingDecisionSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
});

const shopSuspendSchema = z.object({
  isSuspended: z.boolean(),
});

const serviceAreaSchema = z.object({
  name: z.string().trim().min(2),
  city: z.string().trim().min(2),
  pinCodes: z.array(z.string().trim().min(5)).min(1),
  centerLat: z.number(),
  centerLng: z.number(),
  radiusKm: z.number().positive().default(8),
});

const settingSchema = z.object({
  key: z.string().trim().min(2),
  valueJson: z.record(z.unknown()),
});

export const adminRouter = Router();

adminRouter.use(authenticate, requireRoles('SUPER_ADMIN'));

adminRouter.get(
  '/overview',
  asyncHandler(async (_req: AuthenticatedRequest, res: Response) => {
    const overview = await adminService.getPlatformOverview();
    sendSuccess(res, overview, 'Super admin platform overview fetched');
  })
);

adminRouter.patch(
  '/vendors/applications/:applicationId',
  validateBody(vendorDecisionSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof vendorDecisionSchema>;
    const updated = await adminService.reviewVendorApplication({
      applicationId: String(req.params.applicationId),
      decision: body.decision,
      reviewNote: body.reviewNote,
      adminUserId: principal.userId,
    });
    sendSuccess(res, updated, `Vendor application ${body.decision}`);
  })
);

adminRouter.patch(
  '/vendors/applications/bulk',
  validateBody(bulkVendorDecisionSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof bulkVendorDecisionSchema>;
    const result = await adminService.bulkReviewVendorApplications({
      vendorIds: body.vendorIds,
      decision: body.decision,
      reviewerUserId: principal.userId,
    });
    sendSuccess(res, result, 'Bulk vendor application processing complete');
  })
);

adminRouter.post(
  '/payouts/bulk-process',
  validateBody(bulkPayoutProcessSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof bulkPayoutProcessSchema>;
    const result = await adminService.bulkProcessPayouts({
      payoutIds: body.payoutIds,
      reviewerUserId: principal.userId,
    });
    sendSuccess(res, result, 'Bulk payout processing complete');
  })
);

adminRouter.patch(
  '/shops/:shopId/suspension',
  validateBody(shopSuspendSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof shopSuspendSchema>;
    const shop = await ShopModel.findByIdAndUpdate(
      req.params.shopId,
      { $set: { isSuspended: body.isSuspended, isOpen: !body.isSuspended } },
      { new: true }
    ).lean();
    if (!shop) throw new NotFoundError('Shop not found');

    await recordAuditEvent({
      actorUserId: principal.userId,
      actorRole: 'SUPER_ADMIN',
      action: body.isSuspended ? 'SHOP_SUSPENDED' : 'SHOP_REACTIVATED',
      resourceType: 'Shop',
      resourceId: String(shop._id),
    });

    sendSuccess(res, shop, 'Shop suspension status updated');
  })
);

adminRouter.patch(
  '/customers/:customerId/status',
  validateBody(customerStatusSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof customerStatusSchema>;
    const updated = await adminService.updateCustomerAccountStatus({
      customerId: String(req.params.customerId),
      status: body.status,
      adminUserId: principal.userId,
    });
    sendSuccess(res, updated, `Customer account ${body.status}`);
  })
);

adminRouter.patch(
  '/users/:userId/status',
  validateBody(customerStatusSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof customerStatusSchema>;
    const updated = await adminService.updateUserAccountStatus({
      userId: String(req.params.userId),
      status: body.status,
      adminUserId: principal.userId,
    });
    sendSuccess(res, updated, `User account ${body.status}`);
  })
);

adminRouter.delete(
  '/users/:userId',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const result = await adminService.deleteUserAccount({
      userId: String(req.params.userId),
      adminUserId: principal.userId,
    });
    sendSuccess(res, result, 'User account deleted');
  })
);

adminRouter.patch(
  '/users/:userId',
  validateBody(profileDetailsUpdateSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof profileDetailsUpdateSchema>;
    const updated = await adminService.updateUserDetails({
      userId: String(req.params.userId),
      adminUserId: principal.userId,
      ...body,
    });
    sendSuccess(res, updated, 'User profile updated by Super Admin');
  })
);

adminRouter.patch(
  '/users/:userId/password',
  validateBody(resetUserPasswordSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof resetUserPasswordSchema>;
    const updated = await adminService.resetUserPassword({
      userId: String(req.params.userId),
      newPassword: body.newPassword,
      adminUserId: principal.userId,
    });
    sendSuccess(res, updated, 'User password updated by Super Admin');
  })
);

adminRouter.patch(
  '/delivery-partners/:partnerId/verification',
  validateBody(deliveryDecisionSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof deliveryDecisionSchema>;
    const updated = await adminService.verifyDeliveryPartner({
      partnerId: String(req.params.partnerId),
      decision: body.decision,
      adminUserId: principal.userId,
    });
    sendSuccess(res, updated, `Delivery partner ${body.decision.toLowerCase()}`);
  })
);

adminRouter.patch(
  '/buildings/:buildingId/verification',
  validateBody(buildingDecisionSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof buildingDecisionSchema>;
    const updated = await adminService.verifyBuilding({
      buildingId: String(req.params.buildingId),
      decision: body.decision,
      adminUserId: principal.userId,
    });
    sendSuccess(res, updated, `Building verification ${body.decision.toLowerCase()}`);
  })
);

adminRouter.get(
  '/service-areas',
  asyncHandler(async (_req, res: Response) => {
    const areas = await ServiceAreaModel.find().lean();
    sendSuccess(res, areas, 'Service areas fetched');
  })
);

adminRouter.post(
  '/service-areas',
  validateBody(serviceAreaSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const body = req.body as z.infer<typeof serviceAreaSchema>;
    const created = await ServiceAreaModel.create(body);
    sendCreated(res, created, 'Service area created');
  })
);

adminRouter.get(
  '/settings',
  asyncHandler(async (_req, res: Response) => {
    const settings = await PlatformSettingModel.find().lean();
    sendSuccess(res, settings, 'Platform settings fetched');
  })
);

adminRouter.put(
  '/settings',
  validateBody(settingSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof settingSchema>;
    const saved = await adminService.upsertSetting(
      body.key,
      body.valueJson,
      principal.userId
    );
    sendSuccess(res, saved, 'Platform setting saved');
  })
);

adminRouter.get(
  '/audit-logs',
  asyncHandler(async (_req, res: Response) => {
    const logs = await adminService.listAuditLogs();
    sendSuccess(res, logs, 'Audit logs fetched');
  })
);
