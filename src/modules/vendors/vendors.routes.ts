import { Router, type Response } from 'express';
import { z } from 'zod';
import {
  authenticate,
  getPrincipal,
  requireApprovedPartnerAccount,
  requireRoles,
} from '@/middleware/authMiddleware';
import { validateBody } from '@/middleware/validateMiddleware';
import { vendorsService } from '@/modules/vendors/vendors.service';
import type { AuthenticatedRequest } from '@/types/api';
import { sendSuccess } from '@/utils/apiResponse';
import { asyncHandler } from '@/utils/asyncHandler';

const updateVendorOrderStatusSchema = z.object({
  status: z.enum(['new', 'preparing', 'ready', 'done']),
});

const rejectOrderSchema = z.object({
  reasonCode: z
    .enum([
      'OUT_OF_STOCK',
      'STORE_CLOSED',
      'PRODUCT_UNAVAILABLE',
      'DELIVERY_UNAVAILABLE',
      'INCORRECT_ORDER_DETAILS',
      'TECHNICAL_ISSUE',
      'OTHER',
    ])
    .optional(),
  reason: z.string().trim().max(240).optional(),
});

const toggleShopOpenSchema = z.object({
  isOpen: z.boolean().optional(),
});

const updateBankDetailsSchema = z.object({
  accountHolderName: z.string().trim().min(2),
  bankName: z.string().trim().min(2),
  accountNumber: z.string().trim().min(8).max(20),
  ifscCode: z.string().trim().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/i, 'Enter a valid 11-digit IFSC code'),
  branchName: z.string().trim().optional(),
  accountType: z.enum(['SAVINGS', 'CURRENT']).optional(),
});

export const vendorsRouter = Router();

vendorsRouter.use(authenticate, requireRoles('VENDOR'), requireApprovedPartnerAccount);

vendorsRouter.get(
  '/dashboard',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const snapshot = await vendorsService.getDashboardSnapshot(principal.vendorId!);
    sendSuccess(res, snapshot, 'Vendor dashboard fetched');
  })
);

vendorsRouter.patch(
  '/shop/toggle-open',
  validateBody(toggleShopOpenSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof toggleShopOpenSchema>;
    const shop = await vendorsService.toggleShopOpen(principal.vendorId!, body.isOpen);
    sendSuccess(res, shop, 'Shop availability updated');
  })
);

vendorsRouter.patch(
  '/orders/:orderId/status',
  validateBody(updateVendorOrderStatusSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof updateVendorOrderStatusSchema>;
    const updated = await vendorsService.updateVendorOrderStatus({
      vendorId: principal.vendorId!,
      actorUserId: principal.userId,
      shopOrderId: String(req.params.orderId),
      status: body.status,
    });
    sendSuccess(res, updated, 'Vendor order status updated');
  })
);

vendorsRouter.get(
  '/orders/:orderId/pickup-qr',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const qrPayload = await vendorsService.getPickupQrForShopOrder({
      vendorId: principal.vendorId!,
      actorUserId: principal.userId,
      shopOrderId: String(req.params.orderId),
    });
    sendSuccess(res, qrPayload, 'Pickup verification QR ready');
  })
);

vendorsRouter.post(
  '/orders/:orderId/reject',
  validateBody(rejectOrderSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof rejectOrderSchema>;
    const updated = await vendorsService.rejectVendorOrder({
      vendorId: principal.vendorId!,
      actorUserId: principal.userId,
      shopOrderId: String(req.params.orderId),
      reasonCode: body.reasonCode,
      reason: body.reason,
    });
    sendSuccess(res, updated, 'Vendor order rejected');
  })
);

vendorsRouter.post(
  '/settlements/withdraw',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const settlement = await vendorsService.requestBalanceWithdrawal(principal.vendorId!);
    sendSuccess(res, settlement, 'Payout settlement request recorded');
  })
);

vendorsRouter.put(
  '/bank-details',
  validateBody(updateBankDetailsSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof updateBankDetailsSchema>;
    const updated = await vendorsService.updateBankDetails({
      vendorId: principal.vendorId!,
      ...body,
    });
    sendSuccess(res, updated, 'Vendor bank details updated');
  })
);
