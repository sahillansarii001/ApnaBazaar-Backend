import { env } from '@/config/env';
import {
  CartItemModel,
  CartModel,
  GroupCampaignModel,
  InventoryModel,
  ProductModel,
  ShopModel,
} from '@/models';
import { couponsService } from '@/modules/coupons/coupons.service';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from '@/utils/errors';
import { roundRupees, sumRupees } from '@/utils/money';

export const cartService = {
  async ensureCart(customerId: string) {
    let cart = await CartModel.findOne({ customerId });
    if (!cart) {
      cart = await CartModel.create({ customerId });
    }
    return cart;
  },

  async getComputedCart(customerId: string) {
    const cart = await this.ensureCart(customerId);
    const rawItems = await CartItemModel.find({ cartId: cart._id }).lean();

    if (rawItems.length === 0) {
      return {
        cartId: String(cart._id),
        couponCode: cart.couponCode ?? null,
        items: [],
        shopGroups: [],
        summary: {
          regularSubtotal: 0,
          discountedSubtotal: 0,
          groupSavings: 0,
          couponDiscount: 0,
          deliveryFee: 0,
          finalTotal: 0,
          shopCount: 0,
          totalItemsCount: 0,
        },
      };
    }

    const [products, shops, campaigns] = await Promise.all([
      ProductModel.find({
        _id: { $in: rawItems.map((item) => item.productId) },
      }).lean(),
      ShopModel.find({
        _id: { $in: rawItems.map((item) => item.shopId) },
      }).lean(),
      GroupCampaignModel.find({
        _id: {
          $in: rawItems
            .map((item) => item.groupCampaignId)
            .filter(Boolean),
        },
      }).lean(),
    ]);

    const productMap = new Map(products.map((p) => [String(p._id), p]));
    const shopMap = new Map(shops.map((s) => [String(s._id), s]));
    const campaignMap = new Map(campaigns.map((c) => [String(c._id), c]));

    const resolvedItems = rawItems
      .map((item) => {
        const product = productMap.get(String(item.productId));
        const shop = shopMap.get(String(item.shopId));
        if (!product || !shop) return null;

        const linkedCampaign = item.groupCampaignId
          ? campaignMap.get(String(item.groupCampaignId))
          : undefined;

        const unitPrice =
          item.isGroupDeal && linkedCampaign
            ? linkedCampaign.currentPrice
            : product.sellingPrice;
        const regularUnitPrice = product.mrp;

        return {
          id: String(item._id),
          productId: String(product._id),
          shopId: String(shop._id),
          name: product.name,
          unitDetail: `${item.quantity} ${product.unitLabel} × ₹${unitPrice}`,
          unitPrice,
          regularUnitPrice,
          quantity: item.quantity,
          isGroupDeal: item.isGroupDeal,
          groupCampaignId: linkedCampaign ? String(linkedCampaign._id) : undefined,
          imageKey: product.imageKey,
          lineRegularTotal: roundRupees(regularUnitPrice * item.quantity),
          lineNetTotal: roundRupees(unitPrice * item.quantity),
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

    const byShop = new Map<string, typeof resolvedItems>();
    for (const item of resolvedItems) {
      const list = byShop.get(item.shopId) ?? [];
      list.push(item);
      byShop.set(item.shopId, list);
    }

    const shopGroups = Array.from(byShop.entries()).map(([shopId, items], idx) => {
      const shop = shopMap.get(shopId);
      return {
        shopId,
        shopName: shop?.name ?? 'Local Kirana',
        distanceKm: 0.5,
        packageLabel: `Package #${idx + 1}`,
        shopSubtotal: sumRupees(items.map((i) => i.lineNetTotal)),
        items,
      };
    });

    const regularSubtotal = sumRupees(resolvedItems.map((i) => i.lineRegularTotal));
    const discountedSubtotal = sumRupees(resolvedItems.map((i) => i.lineNetTotal));
    const groupSavings = roundRupees(Math.max(0, regularSubtotal - discountedSubtotal));
    const deliveryFee =
      resolvedItems.length > 0 ? env.DEFAULT_BUILDING_DELIVERY_FEE : 0;

    let couponDiscount = 0;
    if (cart.couponCode) {
      try {
        const couponCheck = await couponsService.validateCouponForCustomer({
          code: cart.couponCode,
          customerId,
          orderSubtotal: discountedSubtotal,
          isGroupOrder: resolvedItems.some((item) => item.isGroupDeal),
        });
        couponDiscount = couponCheck.discountAmount;
      } catch {
        couponDiscount = 0;
      }
    }

    const finalTotal = roundRupees(
      Math.max(0, discountedSubtotal - couponDiscount + deliveryFee)
    );

    return {
      cartId: String(cart._id),
      couponCode: cart.couponCode ?? null,
      items: resolvedItems,
      shopGroups,
      summary: {
        regularSubtotal,
        discountedSubtotal,
        groupSavings,
        couponDiscount,
        deliveryFee,
        finalTotal,
        shopCount: shopGroups.length,
        totalItemsCount: resolvedItems.length,
      },
    };
  },

  async addItem(params: {
    customerId: string;
    productId: string;
    shopId?: string;
    quantity: number;
    isGroupDeal?: boolean;
    groupCampaignId?: string;
  }) {
    if (!Number.isInteger(params.quantity) || params.quantity <= 0) {
      throw new BadRequestError('Quantity must be a positive integer');
    }

    const product = await ProductModel.findOne({
      _id: params.productId,
      isActive: true,
      deletedAt: { $exists: false },
    }).lean();
    if (!product) throw new NotFoundError('Product not found');

    const shopId = params.shopId ?? String(product.shopId);
    const shop = await ShopModel.findById(shopId).lean();
    if (!shop || shop.approvalStatus !== 'APPROVED' || shop.isSuspended) {
      throw new BadRequestError('Shop is not currently accepting orders');
    }

    const inventory = await InventoryModel.findOne({ productId: product._id }).lean();
    const cart = await this.ensureCart(params.customerId);
    const existingItem = await CartItemModel.findOne({
      cartId: cart._id,
      productId: product._id,
      shopId: shop._id,
      isGroupDeal: Boolean(params.isGroupDeal),
    });

    const targetQty = (existingItem?.quantity ?? 0) + params.quantity;
    if (!inventory || inventory.stockCount < targetQty) {
      throw new ConflictError(
        `Only ${inventory?.stockCount ?? 0} units available in shop inventory`
      );
    }

    if (existingItem) {
      existingItem.quantity = targetQty;
      if (params.groupCampaignId) {
        existingItem.groupCampaignId = params.groupCampaignId as never;
      }
      await existingItem.save();
    } else {
      await CartItemModel.create({
        cartId: cart._id,
        productId: product._id,
        shopId: shop._id,
        quantity: params.quantity,
        isGroupDeal: Boolean(params.isGroupDeal),
        groupCampaignId: params.groupCampaignId,
      });
    }

    return this.getComputedCart(params.customerId);
  },

  async updateItemQuantity(params: {
    customerId: string;
    cartItemId: string;
    quantity: number;
  }) {
    const cart = await this.ensureCart(params.customerId);
    const item = await CartItemModel.findOne({
      _id: params.cartItemId,
      cartId: cart._id,
    });
    if (!item) throw new NotFoundError('Cart item not found');

    if (params.quantity <= 0) {
      await CartItemModel.deleteOne({ _id: item._id });
      return this.getComputedCart(params.customerId);
    }

    const inventory = await InventoryModel.findOne({ productId: item.productId }).lean();
    if (!inventory || inventory.stockCount < params.quantity) {
      throw new ConflictError('Insufficient shop stock for requested quantity');
    }

    item.quantity = params.quantity;
    await item.save();
    return this.getComputedCart(params.customerId);
  },

  async removeItem(customerId: string, cartItemId: string) {
    const cart = await this.ensureCart(customerId);
    await CartItemModel.deleteOne({ _id: cartItemId, cartId: cart._id });
    return this.getComputedCart(customerId);
  },

  async applyCoupon(customerId: string, code: string) {
    const computed = await this.getComputedCart(customerId);
    if (computed.items.length === 0) {
      throw new BadRequestError('Add items to cart before applying a coupon');
    }

    await couponsService.validateCouponForCustomer({
      code,
      customerId,
      orderSubtotal: computed.summary.discountedSubtotal,
      isGroupOrder: computed.items.some((item) => item.isGroupDeal),
    });

    await CartModel.findOneAndUpdate(
      { customerId },
      { $set: { couponCode: code.trim().toUpperCase() } }
    );
    return this.getComputedCart(customerId);
  },

  async clearCart(customerId: string) {
    const cart = await this.ensureCart(customerId);
    await CartItemModel.deleteMany({ cartId: cart._id });
    await CartModel.findByIdAndUpdate(cart._id, { $unset: { couponCode: '' } });
    return this.getComputedCart(customerId);
  },
};
