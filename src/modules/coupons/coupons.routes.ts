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
import { recordAuditEvent } from '@/services/auditService';
import type { AuthenticatedRequest } from '@/types/api';
import { sendCreated, sendSuccess } from '@/utils/apiResponse';
import { asyncHandler } from '@/utils/asyncHandler';
import { BadRequestError, ConflictError, NotFoundError } from '@/utils/errors';

const validateCouponSchema = z.object({
  code: z.string().trim().min(2),
  orderSubtotal: z.number().min(0),
  isGroupOrder: z.boolean().default(false),
});

const couponBaseSchema = z.object({
  code: z.string().trim().min(3).max(32).toUpperCase(),
  title: z.string().trim().min(3).max(160),
  discountType: z.enum(['PERCENTAGE', 'FIXED']),
  discountValue: z.coerce.number().positive(),
  minOrderValue: z.coerce.number().min(0).default(0),
  maxDiscountAmount: z.coerce.number().positive().optional(),
  startsAt: z.coerce.date().optional(),
  expiresAt: z.coerce.date().optional(),
  usageLimit: z.coerce.number().int().min(1).default(100),
  perUserLimit: z.coerce.number().int().min(1).default(1),
  firstGroupOrderOnly: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

const createCouponSchema = couponBaseSchema.refine(
  (data) => data.discountType !== 'PERCENTAGE' || data.discountValue <= 100,
  { message: 'Percentage discount cannot exceed 100%', path: ['discountValue'] }
);

const updateCouponSchema = couponBaseSchema.partial();

const toggleCouponSchema = z.object({
  isActive: z.boolean().optional(),
});

export const couponsRouter = Router();

couponsRouter.get(
  '/',
  authenticate,
  requireRoles('SUPER_ADMIN'),
  asyncHandler(async (_req, res: Response) => {
    const coupons = await CouponModel.find().sort({ createdAt: -1 }).lean();
    sendSuccess(res, coupons, 'All platform coupons fetched');
  })
);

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
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof createCouponSchema>;

    const duplicate = await CouponModel.exists({ code: body.code });
    if (duplicate) {
      throw new ConflictError(`Coupon code '${body.code}' already exists`);
    }

    const startsAt = body.startsAt ?? new Date();
    const expiresAt =
      body.expiresAt ?? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    if (expiresAt.getTime() <= startsAt.getTime()) {
      throw new BadRequestError('Expiry date must be later than start date');
    }

    const coupon = await CouponModel.create({
      ...body,
      startsAt,
      expiresAt,
    });

    await recordAuditEvent({
      actorUserId: principal.userId,
      actorRole: 'SUPER_ADMIN',
      action: 'COUPON_CREATED',
      resourceType: 'Coupon',
      resourceId: String(coupon._id),
      details: { code: coupon.code },
    });

    sendCreated(res, coupon, 'Coupon created');
  })
);

couponsRouter.patch(
  '/:couponId',
  authenticate,
  requireRoles('SUPER_ADMIN'),
  validateBody(updateCouponSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof updateCouponSchema>;
    const existing = await CouponModel.findById(req.params.couponId);
    if (!existing) throw new NotFoundError('Coupon not found');

    if (body.code && body.code !== existing.code) {
      const codeTaken = await CouponModel.exists({
        _id: { $ne: existing._id },
        code: body.code,
      });
      if (codeTaken) {
        throw new ConflictError(`Coupon code '${body.code}' already exists`);
      }
      existing.code = body.code;
    }

    const nextType = body.discountType ?? existing.discountType;
    const nextValue = body.discountValue ?? existing.discountValue;
    if (nextType === 'PERCENTAGE' && nextValue > 100) {
      throw new BadRequestError('Percentage discount cannot exceed 100%');
    }

    if (body.title !== undefined) existing.title = body.title;
    if (body.discountType !== undefined) existing.discountType = body.discountType;
    if (body.discountValue !== undefined) existing.discountValue = body.discountValue;
    if (body.minOrderValue !== undefined) existing.minOrderValue = body.minOrderValue;
    if (body.maxDiscountAmount !== undefined) existing.maxDiscountAmount = body.maxDiscountAmount;
    if (body.startsAt !== undefined) existing.startsAt = body.startsAt;
    if (body.expiresAt !== undefined) existing.expiresAt = body.expiresAt;
    if (body.usageLimit !== undefined) existing.usageLimit = body.usageLimit;
    if (body.perUserLimit !== undefined) existing.perUserLimit = body.perUserLimit;
    if (body.firstGroupOrderOnly !== undefined) {
      existing.firstGroupOrderOnly = body.firstGroupOrderOnly;
    }
    if (body.isActive !== undefined) existing.isActive = body.isActive;

    await existing.save();

    await recordAuditEvent({
      actorUserId: principal.userId,
      actorRole: 'SUPER_ADMIN',
      action: 'COUPON_UPDATED',
      resourceType: 'Coupon',
      resourceId: String(existing._id),
      details: { code: existing.code },
    });

    sendSuccess(res, existing.toObject(), 'Coupon updated');
  })
);

couponsRouter.patch(
  '/:couponId/toggle',
  authenticate,
  requireRoles('SUPER_ADMIN'),
  validateBody(toggleCouponSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof toggleCouponSchema>;
    const existing = await CouponModel.findById(req.params.couponId);
    if (!existing) throw new NotFoundError('Coupon not found');

    existing.isActive =
      body.isActive !== undefined ? body.isActive : !existing.isActive;
    await existing.save();

    await recordAuditEvent({
      actorUserId: principal.userId,
      actorRole: 'SUPER_ADMIN',
      action: existing.isActive ? 'COUPON_ACTIVATED' : 'COUPON_PAUSED',
      resourceType: 'Coupon',
      resourceId: String(existing._id),
      details: { code: existing.code },
    });

    sendSuccess(
      res,
      existing.toObject(),
      existing.isActive ? 'Coupon activated' : 'Coupon paused'
    );
  })
);

couponsRouter.patch(
  '/:couponId/deactivate',
  authenticate,
  requireRoles('SUPER_ADMIN'),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const updated = await CouponModel.findByIdAndUpdate(
      req.params.couponId,
      { $set: { isActive: false } },
      { new: true }
    ).lean();
    if (!updated) throw new NotFoundError('Coupon not found');
    sendSuccess(res, updated, 'Coupon deactivated');
  })
);

couponsRouter.delete(
  '/:couponId',
  authenticate,
  requireRoles('SUPER_ADMIN'),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const deleted = await CouponModel.findByIdAndDelete(req.params.couponId).lean();
    if (!deleted) throw new NotFoundError('Coupon not found');

    await recordAuditEvent({
      actorUserId: principal.userId,
      actorRole: 'SUPER_ADMIN',
      action: 'COUPON_DELETED',
      resourceType: 'Coupon',
      resourceId: String(deleted._id),
      details: { code: deleted.code },
    });

    sendSuccess(res, { deleted: true, id: String(deleted._id) }, 'Coupon deleted');
  })
);
