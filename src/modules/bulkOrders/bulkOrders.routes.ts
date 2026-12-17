import { Router, type Response } from 'express';
import { z } from 'zod';
import {
  authenticate,
  getPrincipal,
  requireApprovedPartnerAccount,
  requireRoles,
} from '@/middleware/authMiddleware';
import { validateBody } from '@/middleware/validateMiddleware';
import { bulkOrdersService } from '@/modules/bulkOrders/bulkOrders.service';
import type { AuthenticatedRequest } from '@/types/api';
import { sendSuccess } from '@/utils/apiResponse';
import { asyncHandler } from '@/utils/asyncHandler';

const updateBulkOrderStatusSchema = z.object({
  status: z.enum(['OUT_FOR_DELIVERY', 'DELIVERED']),
});

export const bulkOrdersRouter = Router();

bulkOrdersRouter.use(authenticate);

bulkOrdersRouter.get(
  '/',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);

    if (principal.activeRole === 'VENDOR' && principal.vendorId) {
      const result = await bulkOrdersService.listForVendor(principal.vendorId);
      sendSuccess(res, { scope: 'VENDOR', ...result }, 'Vendor bulk orders fetched');
      return;
    }

    if (principal.activeRole === 'BUILDING_ADMIN' && principal.buildingId) {
      const orders = await bulkOrdersService.listForBuilding(principal.buildingId);
      sendSuccess(res, { scope: 'BUILDING_ADMIN', orders }, 'Building bulk orders fetched');
      return;
    }

    if (principal.activeRole === 'SUPER_ADMIN') {
      const orders = await bulkOrdersService.listAll();
      sendSuccess(res, { scope: 'SUPER_ADMIN', orders }, 'All bulk orders fetched');
      return;
    }

    sendSuccess(
      res,
      { scope: principal.activeRole, available: [], mine: [], orders: [] },
      'No bulk orders available'
    );
  })
);

bulkOrdersRouter.post(
  '/:bulkOrderId/accept',
  requireRoles('VENDOR'),
  requireApprovedPartnerAccount,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const order = await bulkOrdersService.acceptBulkOrder({
      bulkOrderId: String(req.params.bulkOrderId),
      vendorId: principal.vendorId!,
    });
    sendSuccess(res, order, 'Building bulk order accepted');
  })
);

bulkOrdersRouter.patch(
  '/:bulkOrderId/status',
  requireRoles('VENDOR'),
  requireApprovedPartnerAccount,
  validateBody(updateBulkOrderStatusSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof updateBulkOrderStatusSchema>;
    const order = await bulkOrdersService.updateBulkOrderStatus({
      bulkOrderId: String(req.params.bulkOrderId),
      vendorId: principal.vendorId!,
      status: body.status,
    });
    sendSuccess(res, order, 'Building bulk order status updated');
  })
);
