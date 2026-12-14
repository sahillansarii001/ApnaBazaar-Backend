import { Router, type Response } from 'express';
import { z } from 'zod';
import {
  authenticate,
  getPrincipal,
  requireRoles,
} from '@/middleware/authMiddleware';
import { validateBody } from '@/middleware/validateMiddleware';
import { CouponModel } from '@/models';
import { couponsService } from '@/modules/coupons/coupons.service';
import type { AuthenticatedRequest } from '@/types/api';
import { sendCreated, sendSuccess } from '@/utils/apiResponse';
import { asyncHandler } from '@/utils/asyncHandler';
import { NotFoundError } from '@/utils/errors';

const validateCouponSchema = z.object({
  code: z.string().trim().min(2),
  orderSubtotal: z.number().min(0),
  isGroupOrder: z.boolean().default(false),
});

const createCouponSchema = z.object({
  code: z.string().trim().min(3).toUpperCase(),
  title: z.string().trim().min(3),
  discountType: z.enum(['PERCENTAGE', 'FIXED']),
  discountValue: z.number().positive(),
  minOrderValue: z.number().min(0).default(0),
  maxDiscountAmount: z.number().positive().optional(),
  startsAt: z.coerce.date(),
  expiresAt: z.coerce.date(),
  usageLimit: z.number().int().min(1).default(100),
  perUserLimit: z.number().int().min(1).default(1),
  firstGroupOrderOnly: z.boolean().default(false),
});

export const couponsRouter = Router();

couponsRouter.get(
  '/active',
  authenticate,
  asyncHandler(async (_req, res: Response) => {
    const now = new Date();
    const coupons = await CouponModel.find({
      isActive: true,
      startsAt: { $lte: now },
      expiresAt: { $gte: now },
    }).lean();
    sendSuccess(res, coupons, 'Active coupons fetched');
  })
);

couponsRouter.post(
  '/validate',
  authenticate,
  requireRoles('CUSTOMER'),
  validateBody(validateCouponSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof validateCouponSchema>;
    const validation = await couponsService.validateCouponForCustomer({
      code: body.code,
      customerId: principal.customerId!,
      orderSubtotal: body.orderSubtotal,
      isGroupOrder: body.isGroupOrder,
    });
    sendSuccess(
      res,
      {
        code: validation.coupon.code,
        title: validation.coupon.title,
        discountAmount: validation.discountAmount,
      },
      'Coupon is valid'
    );
  })
);

couponsRouter.post(
  '/',
  authenticate,
  requireRoles('SUPER_ADMIN'),
  validateBody(createCouponSchema),
  asyncHandler(async (req, res: Response) => {
    const body = req.body as z.infer<typeof createCouponSchema>;
    const coupon = await CouponModel.create(body);
    sendCreated(res, coupon, 'Coupon created');
  })
);

couponsRouter.patch(
  '/:couponId/deactivate',
  authenticate,
  requireRoles('SUPER_ADMIN'),
  asyncHandler(async (req, res: Response) => {
    const updated = await CouponModel.findByIdAndUpdate(
      req.params.couponId,
      { $set: { isActive: false } },
      { new: true }
    ).lean();
    if (!updated) throw new NotFoundError('Coupon not found');
    sendSuccess(res, updated, 'Coupon deactivated');
  })
);
