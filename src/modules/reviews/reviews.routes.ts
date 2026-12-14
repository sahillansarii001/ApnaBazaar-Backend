import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  authenticate,
  getPrincipal,
  requireRoles,
} from '@/middleware/authMiddleware';
import { validateBody } from '@/middleware/validateMiddleware';
import {
  OrderModel,
  ReviewModel,
  ShopModel,
  ShopOrderModel,
} from '@/models';
import type { AuthenticatedRequest } from '@/types/api';
import { sendCreated, sendSuccess } from '@/utils/apiResponse';
import { asyncHandler } from '@/utils/asyncHandler';
import { ForbiddenError, NotFoundError } from '@/utils/errors';
import { roundRupees } from '@/utils/money';

const createReviewSchema = z.object({
  orderId: z.string().min(1),
  shopId: z.string().min(1),
  productId: z.string().optional(),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(500).optional(),
});

const moderateSchema = z.object({
  isHidden: z.boolean(),
});

export const reviewsRouter = Router();

reviewsRouter.get(
  '/shop/:shopId',
  asyncHandler(async (req: Request, res: Response) => {
    const reviews = await ReviewModel.find({
      shopId: req.params.shopId,
      isHidden: false,
    })
      .sort({ createdAt: -1 })
      .lean();
    sendSuccess(res, reviews, 'Shop reviews fetched');
  })
);

reviewsRouter.post(
  '/',
  authenticate,
  requireRoles('CUSTOMER'),
  validateBody(createReviewSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof createReviewSchema>;

    // Verify completed purchase belonging to this customer & shop
    const deliveredOrder = await OrderModel.findOne({
      _id: body.orderId,
      customerId: principal.customerId,
      overallStatus: 'DELIVERED',
    }).lean();

    if (!deliveredOrder) {
      throw new ForbiddenError(
        'Reviews can only be submitted for your delivered orders'
      );
    }

    const matchingShopOrder = await ShopOrderModel.exists({
      orderId: deliveredOrder._id,
      shopId: body.shopId,
    });
    if (!matchingShopOrder) {
      throw new ForbiddenError('This order did not purchase items from the selected shop');
    }

    const review = await ReviewModel.create({
      customerId: principal.customerId,
      orderId: body.orderId,
      shopId: body.shopId,
      productId: body.productId,
      rating: body.rating,
      comment: body.comment,
      isVerifiedPurchase: true,
    });

    const visibleReviews = await ReviewModel.find({
      shopId: body.shopId,
      isHidden: false,
    }).lean();
    const avgRating =
      visibleReviews.reduce((acc, r) => acc + r.rating, 0) /
      Math.max(1, visibleReviews.length);

    await ShopModel.findByIdAndUpdate(body.shopId, {
      $set: {
        rating: roundRupees(avgRating),
        reviewsCount: visibleReviews.length,
      },
    });

    sendCreated(res, review, 'Verified review submitted');
  })
);

reviewsRouter.patch(
  '/:reviewId/moderate',
  authenticate,
  requireRoles('SUPER_ADMIN'),
  validateBody(moderateSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const body = req.body as z.infer<typeof moderateSchema>;
    const updated = await ReviewModel.findByIdAndUpdate(
      req.params.reviewId,
      { $set: { isHidden: body.isHidden } },
      { new: true }
    ).lean();
    if (!updated) throw new NotFoundError('Review not found');
    sendSuccess(res, updated, 'Review moderation updated');
  })
);
