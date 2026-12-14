import { Router, type Response } from 'express';
import { authenticate, getPrincipal } from '@/middleware/authMiddleware';
import { DeliveryPackageModel, OrderModel, ShopModel } from '@/models';
import type { AuthenticatedRequest } from '@/types/api';
import { sendSuccess } from '@/utils/apiResponse';
import { asyncHandler } from '@/utils/asyncHandler';
import { ForbiddenError, NotFoundError } from '@/utils/errors';

export const packagesRouter = Router();

packagesRouter.use(authenticate);

packagesRouter.get(
  '/order/:orderId',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const order = await OrderModel.findById(req.params.orderId).lean();
    if (!order) throw new NotFoundError('Order not found');

    if (
      principal.activeRole === 'CUSTOMER' &&
      String(order.customerId) !== principal.customerId
    ) {
      throw new ForbiddenError('Cannot access packages for another customer order');
    }

    const packages = await DeliveryPackageModel.find({
      customerId: order.customerId,
    })
      .populate('shopId', 'name area')
      .lean();

    const scopedPackages =
      principal.activeRole === 'VENDOR' && principal.vendorId
        ? await (async () => {
            const shops = await ShopModel.find({ vendorId: principal.vendorId })
              .select('_id')
              .lean();
            const allowedShopIds = new Set(shops.map((s) => String(s._id)));
            return packages.filter((p) => {
              const s = p.shopId as unknown as { _id: unknown };
              return allowedShopIds.has(String(s._id));
            });
          })()
        : packages;

    sendSuccess(res, scopedPackages, 'Order delivery packages fetched');
  })
);
