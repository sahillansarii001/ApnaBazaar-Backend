import { CouponModel, CouponRedemptionModel, OrderModel } from '@/models';
import { BadRequestError, NotFoundError } from '@/utils/errors';
import { roundRupees } from '@/utils/money';

export const couponsService = {
  async validateCouponForCustomer(params: {
    code: string;
    customerId: string;
    orderSubtotal: number;
    isGroupOrder: boolean;
  }) {
    const normalizedCode = params.code.trim().toUpperCase();
    const coupon = await CouponModel.findOne({ code: normalizedCode }).lean();
    if (!coupon || !coupon.isActive) {
      throw new NotFoundError('Invalid or inactive coupon code');
    }

    const now = Date.now();
    if (now < coupon.startsAt.getTime() || now > coupon.expiresAt.getTime()) {
      throw new BadRequestError('Coupon has expired or is not active yet');
    }

    if (coupon.usedCount >= coupon.usageLimit) {
      throw new BadRequestError('Coupon usage limit reached');
    }

    if (params.orderSubtotal < coupon.minOrderValue) {
      throw new BadRequestError(
        `Minimum order of ₹${coupon.minOrderValue} required for ${coupon.code}`
      );
    }

    const customerRedemptions = await CouponRedemptionModel.countDocuments({
      couponId: coupon._id,
      customerId: params.customerId,
    });
    if (customerRedemptions >= coupon.perUserLimit) {
      throw new BadRequestError('You have already used this coupon');
    }

    if (coupon.firstGroupOrderOnly) {
      if (!params.isGroupOrder) {
        throw new BadRequestError('Coupon applies only to group orders');
      }
      const priorGroupOrders = await OrderModel.countDocuments({
        customerId: params.customerId,
        isGroupOrder: true,
        overallStatus: { $ne: 'CANCELLED' },
      });
      if (priorGroupOrders > 0) {
        throw new BadRequestError('Coupon valid only on first group order');
      }
    }

    let discountAmount =
      coupon.discountType === 'PERCENTAGE'
        ? roundRupees((params.orderSubtotal * coupon.discountValue) / 100)
        : coupon.discountValue;

    if (coupon.maxDiscountAmount !== undefined) {
      discountAmount = Math.min(discountAmount, coupon.maxDiscountAmount);
    }
    discountAmount = Math.min(discountAmount, params.orderSubtotal);

    return {
      coupon,
      discountAmount: roundRupees(discountAmount),
    };
  },
};
