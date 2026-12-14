import { Router, type Response } from 'express';
import { z } from 'zod';
import {
  authenticate,
  getPrincipal,
  requireApprovedPartnerAccount,
  requireRoles,
} from '@/middleware/authMiddleware';
import { validateBody } from '@/middleware/validateMiddleware';
import {
  InventoryModel,
  InventoryMovementModel,
  ProductModel,
  ShopModel,
} from '@/models';
import { notificationsService } from '@/modules/notifications/notifications.service';
import type { AuthenticatedRequest } from '@/types/api';
import { sendSuccess } from '@/utils/apiResponse';
import { asyncHandler } from '@/utils/asyncHandler';
import { BadRequestError, NotFoundError } from '@/utils/errors';

const adjustInventorySchema = z.object({
  delta: z.number().int().refine((value) => value !== 0, 'Adjustment delta cannot be 0'),
  reason: z.string().trim().min(2).default('RESTOCK'),
});

export const inventoryRouter = Router();

inventoryRouter.use(authenticate, requireRoles('VENDOR'), requireApprovedPartnerAccount);

inventoryRouter.get(
  '/low-stock',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const shop = await ShopModel.findOne({ vendorId: principal.vendorId }).lean();
    if (!shop) throw new NotFoundError('Shop not found');

    const items = await InventoryModel.find({
      shopId: shop._id,
      isLowStock: true,
    })
      .populate('productId')
      .lean();
    sendSuccess(res, items, 'Low-stock inventory items fetched');
  })
);

inventoryRouter.get(
  '/movements',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const shop = await ShopModel.findOne({ vendorId: principal.vendorId }).lean();
    if (!shop) throw new NotFoundError('Shop not found');

    const inventories = await InventoryModel.find({ shopId: shop._id })
      .select('_id')
      .lean();
    const movements = await InventoryMovementModel.find({
      inventoryId: { $in: inventories.map((item) => item._id) },
    })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    sendSuccess(res, movements, 'Inventory movement ledger fetched');
  })
);

inventoryRouter.patch(
  '/:productId/adjust',
  validateBody(adjustInventorySchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const shop = await ShopModel.findOne({ vendorId: principal.vendorId }).lean();
    if (!shop) throw new NotFoundError('Shop not found');

    const body = req.body as z.infer<typeof adjustInventorySchema>;
    const existing = await InventoryModel.findOne({
      productId: req.params.productId,
      shopId: shop._id,
    });
    if (!existing) throw new NotFoundError('Inventory record not found');

    if (existing.stockCount + body.delta < 0) {
      throw new BadRequestError('Adjustment would reduce stock below zero');
    }

    const nextStock = existing.stockCount + body.delta;
    existing.stockCount = nextStock;
    existing.isLowStock = nextStock <= existing.lowStockThreshold;
    await existing.save();

    await InventoryMovementModel.create({
      inventoryId: existing._id,
      delta: body.delta,
      balanceAfter: nextStock,
      reason: body.reason,
      actorUserId: principal.userId,
    });

    if (existing.isLowStock) {
      const product = await ProductModel.findById(existing.productId).lean();
      await notificationsService.createAndQueue({
        userId: principal.userId,
        title: `Low stock alert: ${product?.name ?? 'Product'}`,
        body: `Stock level is now ${nextStock} ${existing.stockUnit}.`,
        category: 'LOW_STOCK',
      });
    }

    sendSuccess(res, existing.toObject(), 'Inventory adjusted');
  })
);
