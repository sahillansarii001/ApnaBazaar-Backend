import { env } from '@/config/env';
import {
  canTransitionOrderStatus,
  mapOrderStatusToCustomerLabel,
  type PaymentMethod,
} from '@/constants/domainRules';
import { calculateRouteMetrics } from '@/integrations/maps/googleMapsAdapter';
import { createRazorpayPaymentOrder } from '@/integrations/razorpay/razorpayAdapter';
import { cartService } from '@/modules/cart/cart.service';
import {
  BuildingModel,
  CartItemModel,
  CartModel,
  CouponModel,
  CouponRedemptionModel,
  CustomerModel,
  DeliveryAssignmentModel,
  DeliveryPackageModel,
  DeliveryPartnerModel,
  DeliveryStopModel,
  GroupCampaignModel,
  InventoryModel,
  InventoryMovementModel,
  OrderItemModel,
  OrderModel,
  OrderStatusHistoryModel,
  PaymentAllocationModel,
  PaymentModel,
  ProductModel,
  QRTokenModel,
  ShopModel,
  ShopOrderModel,
  UserProfileModel,
  VendorModel,
  VendorSettlementModel,
} from '@/models';
import { couponsService } from '@/modules/coupons/coupons.service';
import { notificationsService } from '@/modules/notifications/notifications.service';
import { emitSocketEvent } from '@/sockets/socketGateway';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from '@/utils/errors';
import { calculateCommissionSplit, roundRupees, sumRupees } from '@/utils/money';
import { issueSignedQrToken } from '@/utils/qrTokens';

interface CheckoutLineInput {
  productId: string;
  shopId?: string;
  quantity: number;
  isGroupDeal?: boolean;
  groupCampaignId?: string;
}

async function generateUniqueOrderNumber(): Promise<string> {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const candidate = `#AB-${Math.floor(100000 + Math.random() * 900000)}`;
    if (!(await OrderModel.exists({ orderNumber: candidate }))) return candidate;
  }
  return `#AB-${Date.now()}`;
}

export const ordersService = {
  async listCustomerOrders(customerId: string) {
    const orders = await OrderModel.find({ customerId })
      .sort({ placedAt: -1 })
      .lean();

    const shopOrders = await ShopOrderModel.find({
      orderId: { $in: orders.map((o) => o._id) },
    })
      .populate('shopId')
      .lean();

    const orderItems = await OrderItemModel.find({
      shopOrderId: { $in: shopOrders.map((so) => so._id) },
    }).lean();

    const packages = await DeliveryPackageModel.find({
      customerId,
    }).lean();

    return orders.map((order) => {
      const childShopOrders = shopOrders.filter(
        (so) => String(so.orderId) === String(order._id)
      );
      const items = orderItems.filter((item) =>
        childShopOrders.some((so) => String(so._id) === String(item.shopOrderId))
      );
      const orderPackages = packages.filter((pkg) =>
        childShopOrders.some((so) => String(so._id) === String(pkg.shopOrderId))
      );
      const shopNames = childShopOrders
        .map((so) => {
          const shop = so.shopId as unknown as { name?: string };
          return shop?.name;
        })
        .filter(Boolean);

      return {
        id: String(order._id),
        orderNumber: order.orderNumber,
        shopSummary: shopNames.join(' + ') || 'Local Kirana',
        itemsSummary:
          items.map((i) => `${i.productName} (${i.quantity})`).join(' + ') || 'Grocery Order',
        totalAmount: order.payableTotal,
        savingsAmount: order.groupSavingsAmount,
        status: mapOrderStatusToCustomerLabel(order.overallStatus),
        rawStatus: order.overallStatus,
        paymentMethod: order.paymentMethod,
        paymentStatus: order.paymentStatus,
        paymentLabel:
          order.paymentStatus === 'REFUNDED'
            ? 'Refunded'
            : order.paymentStatus === 'CAPTURED'
              ? `Paid (${order.paymentMethod})`
              : order.paymentMethod === 'COD'
                ? 'COD'
                : `Payment Pending (${order.paymentMethod})`,
        placedAtText: order.placedAt.toLocaleDateString('en-IN', {
          day: '2-digit',
          month: 'short',
        }),
        isGroupOrder: order.isGroupOrder,
        packages: orderPackages.map((pkg) => ({
          id: String(pkg._id),
          packageCode: pkg.packageCode,
          pickupVerified: pkg.pickupVerified,
          handoverVerified: pkg.handoverVerified,
        })),
      };
    });
  },

  async getOrderDetails(
    orderId: string,
    customerId?: string,
    isAdmin = false
  ) {
    const query: Record<string, unknown> = { _id: orderId };
    if (!isAdmin && customerId) {
      query.customerId = customerId;
    }
    const order = await OrderModel.findOne(query).lean();
    if (!order) throw new NotFoundError('Order not found');

    const [shopOrders, statusHistory] = await Promise.all([
      ShopOrderModel.find({ orderId: order._id }).populate('shopId').lean(),
      OrderStatusHistoryModel.find({ orderId: order._id })
        .sort({ createdAt: 1 })
        .lean(),
    ]);

    const orderItems = await OrderItemModel.find({
      shopOrderId: { $in: shopOrders.map((so) => so._id) },
    }).lean();

    return {
      order,
      shopOrders,
      items: orderItems,
      statusHistory,
    };
  },

  async createMultiShopCheckout(params: {
    customerId: string;
    actorUserId: string;
    buildingName: string;
    flatLabel: string;
    paymentMethod: PaymentMethod;
    couponCode?: string;
    idempotencyKey?: string;
    deliveryInstructions?: string;
    items?: CheckoutLineInput[];
  }) {
    if (params.idempotencyKey) {
      const existingOrder = await OrderModel.findOne({
        customerId: params.customerId,
        idempotencyKey: params.idempotencyKey,
      }).lean();

      if (existingOrder) {
        const existingShopOrders = await ShopOrderModel.find({
          orderId: existingOrder._id,
        }).lean();
        const existingPayment = await PaymentModel.findOne({
          orderId: existingOrder._id,
        }).lean();

        return {
          order: existingOrder,
          shopOrders: existingShopOrders,
          payment: existingPayment,
          idempotentReplay: true,
        };
      }
    }

    const cart = await CartModel.findOne({ customerId: params.customerId }).lean();
    const cartItems = cart
      ? await CartItemModel.find({ cartId: cart._id }).lean()
      : [];

    const sourceLines: CheckoutLineInput[] =
      cartItems.length > 0
        ? cartItems.map((item) => ({
            productId: String(item.productId),
            shopId: String(item.shopId),
            quantity: item.quantity,
            isGroupDeal: item.isGroupDeal,
            groupCampaignId: item.groupCampaignId
              ? String(item.groupCampaignId)
              : undefined,
          }))
        : params.items ?? [];

    if (sourceLines.length === 0) {
      throw new BadRequestError('Your cart is empty. Add items before checking out.');
    }

    const products = await ProductModel.find({
      _id: { $in: sourceLines.map((line) => line.productId) },
      isActive: true,
      deletedAt: { $exists: false },
    }).lean();
    const productMap = new Map(products.map((p) => [String(p._id), p]));

    const shops = await ShopModel.find({
      _id: {
        $in: products.map((p) => p.shopId).concat((sourceLines.map((l) => l.shopId).filter(Boolean) as never[])),
      },
      approvalStatus: 'APPROVED',
      isSuspended: false,
    }).lean();
    const shopMap = new Map(shops.map((s) => [String(s._id), s]));

    const campaignIds = sourceLines
      .map((line) => line.groupCampaignId)
      .filter((id): id is string => Boolean(id));
    const campaigns = await GroupCampaignModel.find({
      _id: { $in: campaignIds },
    }).lean();
    const campaignMap = new Map(campaigns.map((c) => [String(c._id), c]));

    const validatedLines = sourceLines.map((line) => {
      const product = productMap.get(line.productId);
      if (!product) {
        throw new NotFoundError(`Product ${line.productId} is unavailable`);
      }
      const shopId = line.shopId ?? String(product.shopId);
      const shop = shopMap.get(shopId);
      if (!shop) {
        throw new BadRequestError(`Shop ${shopId} is not currently accepting orders`);
      }

      const linkedCampaign = line.groupCampaignId
        ? campaignMap.get(line.groupCampaignId)
        : undefined;
      const authoritativeUnitPrice =
        line.isGroupDeal && linkedCampaign
          ? linkedCampaign.currentPrice
          : product.sellingPrice;

      return {
        product,
        shop,
        quantity: line.quantity,
        isGroupDeal: Boolean(line.isGroupDeal),
        groupCampaignId: linkedCampaign ? String(linkedCampaign._id) : undefined,
        unitPrice: authoritativeUnitPrice,
        mrpUnitPrice: product.mrp,
        lineRegularTotal: roundRupees(product.mrp * line.quantity),
        lineNetTotal: roundRupees(authoritativeUnitPrice * line.quantity),
      };
    });

    const deductedStock: Array<{
      inventoryId: string;
      quantity: number;
      productName: string;
    }> = [];

    try {
      for (const line of validatedLines) {
        const updatedInventory = await InventoryModel.findOneAndUpdate(
          {
            productId: line.product._id,
            stockCount: { $gte: line.quantity },
          },
          { $inc: { stockCount: -line.quantity } },
          { new: true }
        ).lean();

        if (!updatedInventory) {
          throw new ConflictError(`Insufficient stock for ${line.product.name}`);
        }

        const isNowLowStock =
          updatedInventory.stockCount <= updatedInventory.lowStockThreshold;
        if (isNowLowStock !== updatedInventory.isLowStock) {
          await InventoryModel.findByIdAndUpdate(updatedInventory._id, {
            $set: { isLowStock: isNowLowStock },
          });
        }

        deductedStock.push({
          inventoryId: String(updatedInventory._id),
          quantity: line.quantity,
          productName: line.product.name,
        });
      }
    } catch (error) {
      for (const item of deductedStock) {
        await InventoryModel.findByIdAndUpdate(item.inventoryId, {
          $inc: { stockCount: item.quantity },
        });
      }
      throw error;
    }

    const regularSubtotal = sumRupees(validatedLines.map((l) => l.lineRegularTotal));
    const discountedSubtotal = sumRupees(validatedLines.map((l) => l.lineNetTotal));
    const groupSavingsAmount = roundRupees(
      Math.max(0, regularSubtotal - discountedSubtotal)
    );
    const isGroupOrder = validatedLines.some((line) => line.isGroupDeal);
    const deliveryFee = env.DEFAULT_BUILDING_DELIVERY_FEE;

    let couponId: string | undefined;
    let couponDiscountAmount = 0;
    const effectiveCouponCode = params.couponCode || cart?.couponCode;

    if (effectiveCouponCode) {
      const couponResult = await couponsService.validateCouponForCustomer({
        code: effectiveCouponCode,
        customerId: params.customerId,
        orderSubtotal: discountedSubtotal,
        isGroupOrder,
      });
      couponId = String(couponResult.coupon._id);
      couponDiscountAmount = couponResult.discountAmount;
    }

    const payableTotal = roundRupees(
      Math.max(0, discountedSubtotal - couponDiscountAmount + deliveryFee)
    );
    const orderNumber = await generateUniqueOrderNumber();
    const isCod = params.paymentMethod === 'COD';

    const order = await OrderModel.create({
      orderNumber,
      customerId: params.customerId,
      buildingName: params.buildingName,
      flatLabel: params.flatLabel,
      deliveryAddressSnapshot: `${params.flatLabel}, ${params.buildingName}${
        params.deliveryInstructions ? ` (${params.deliveryInstructions})` : ''
      }`,
      couponId,
      couponCode: effectiveCouponCode?.toUpperCase(),
      regularSubtotal,
      groupSavingsAmount,
      couponDiscountAmount,
      deliveryFee,
      payableTotal,
      paymentMethod: params.paymentMethod,
      paymentStatus: 'PENDING',
      overallStatus: isCod ? 'CONFIRMED' : 'PENDING_PAYMENT',
      isGroupOrder,
      idempotencyKey: params.idempotencyKey,
    });

    await OrderStatusHistoryModel.create({
      orderId: order._id,
      toStatus: order.overallStatus,
      changedByUserId: params.actorUserId,
      note: isCod
        ? 'COD order confirmed on checkout'
        : 'Awaiting Razorpay payment verification',
    });

    if (couponId) {
      await CouponRedemptionModel.create({
        couponId,
        customerId: params.customerId,
        orderId: order._id,
        discountApplied: couponDiscountAmount,
      });
      await CouponModel.findByIdAndUpdate(couponId, { $inc: { usedCount: 1 } });
    }

    const linesByShop = new Map<string, typeof validatedLines>();
    for (const line of validatedLines) {
      const key = String(line.shop._id);
      const group = linesByShop.get(key) ?? [];
      group.push(line);
      linesByShop.set(key, group);
    }

    const createdShopOrders = [];
    let shopSeq = 1;
    for (const [shopId, shopLines] of linesByShop.entries()) {
      const shopRegular = sumRupees(shopLines.map((l) => l.lineRegularTotal));
      const shopSubtotal = sumRupees(shopLines.map((l) => l.lineNetTotal));
      const shopDiscount = roundRupees(Math.max(0, shopRegular - shopSubtotal));
      const { platformCommission, netAmount } = calculateCommissionSplit(
        shopSubtotal,
        env.PLATFORM_COMMISSION_RATE
      );

      const shopOrder = await ShopOrderModel.create({
        orderId: order._id,
        shopId,
        vendorOrderNumber: `${orderNumber}-S${shopSeq}`,
        subtotal: shopSubtotal,
        discountAmount: shopDiscount,
        platformCommission,
        netShopAmount: netAmount,
        status: order.overallStatus,
        isGroupDeal: shopLines.some((l) => l.isGroupDeal),
      });

      await OrderItemModel.insertMany(
        shopLines.map((line) => ({
          shopOrderId: shopOrder._id,
          productId: line.product._id,
          productName: line.product.name,
          packLabel: `${line.quantity} ${line.product.unitLabel} × ₹${line.unitPrice}`,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          mrpUnitPrice: line.mrpUnitPrice,
          lineTotal: line.lineNetTotal,
          isGroupDeal: line.isGroupDeal,
          groupCampaignId: line.groupCampaignId,
        }))
      );

      createdShopOrders.push(shopOrder);
      shopSeq += 1;
    }

    const gatewayOrder = isCod
      ? null
      : await createRazorpayPaymentOrder({
          amountRupees: payableTotal,
          receipt: orderNumber,
          notes: {
            orderId: String(order._id),
            customerId: params.customerId,
          },
        });

    const payment = await PaymentModel.create({
      orderId: order._id,
      customerId: params.customerId,
      provider: isCod ? 'COD' : 'RAZORPAY',
      razorpayOrderId: gatewayOrder?.gatewayOrderId,
      amount: payableTotal,
      method: params.paymentMethod,
      status: 'PENDING',
    });

    await PaymentAllocationModel.insertMany(
      createdShopOrders.map((shopOrder, index) => ({
        paymentId: payment._id,
        shopOrderId: shopOrder._id,
        shopId: shopOrder.shopId,
        grossAmount: shopOrder.subtotal,
        platformCommission: shopOrder.platformCommission,
        deliveryFeeShare: index === 0 ? deliveryFee : 0,
        vendorNetAmount: shopOrder.netShopAmount,
      }))
    );

    if (isCod) {
      await this.confirmAndProvisionOrder({
        orderId: String(order._id),
        actorUserId: params.actorUserId,
      });
    }

    return {
      order: await OrderModel.findById(order._id).lean(),
      shopOrders: createdShopOrders.map((so) => so.toObject()),
      payment: payment.toObject(),
      gatewayOrder,
      idempotentReplay: false,
    };
  },

  async confirmAndProvisionOrder(params: {
    orderId: string;
    actorUserId: string;
  }) {
    const order = await OrderModel.findById(params.orderId);
    if (!order) throw new NotFoundError('Order not found');

    const previousStatus = order.overallStatus;
    if (previousStatus === 'CONFIRMED') {
      // COD orders are created already CONFIRMED but still need first-time provisioning
      const alreadyProvisioned = await VendorSettlementModel.exists({
        orderId: order._id,
      });
      if (alreadyProvisioned) {
        return order.toObject();
      }
    }

    order.overallStatus = 'CONFIRMED';
    await order.save();

    await ShopOrderModel.updateMany(
      { orderId: order._id },
      { $set: { status: 'CONFIRMED' } }
    );

    if (previousStatus === 'PENDING_PAYMENT') {
      await OrderStatusHistoryModel.create({
        orderId: order._id,
        fromStatus: previousStatus,
        toStatus: 'CONFIRMED',
        changedByUserId: params.actorUserId,
        note: 'Online payment verified via Razorpay',
      });
    }

    const [shopOrders, customer] = await Promise.all([
      ShopOrderModel.find({ orderId: order._id }).lean(),
      CustomerModel.findById(order.customerId).lean(),
    ]);

    if (customer) {
      await CustomerModel.findByIdAndUpdate(customer._id, {
        $inc: { ordersCount: 1, totalSpent: order.payableTotal },
      });
    }

    const cart = await CartModel.findOne({ customerId: order.customerId }).lean();
    if (cart) {
      await CartItemModel.deleteMany({ cartId: cart._id });
      await CartModel.findByIdAndUpdate(cart._id, { $unset: { couponCode: '' } });
    }

    const shops = await ShopModel.find({
      _id: { $in: shopOrders.map((so) => so.shopId) },
    }).lean();
    const shopMap = new Map(shops.map((s) => [String(s._id), s]));

    const customerProfile = customer
      ? await UserProfileModel.findOne({ userId: customer.userId }).lean()
      : null;

    for (const shopOrder of shopOrders) {
      const shop = shopMap.get(String(shopOrder.shopId));
      if (!shop) continue;

      const vendor = await VendorModel.findById(shop.vendorId);
      if (vendor) {
        vendor.pendingSettlement = roundRupees(
          vendor.pendingSettlement + shopOrder.netShopAmount
        );
        vendor.totalRevenue = roundRupees(
          vendor.totalRevenue + shopOrder.subtotal
        );
        await vendor.save();

        await VendorSettlementModel.create({
          vendorId: vendor._id,
          shopId: shop._id,
          orderId: order._id,
          shopOrderId: shopOrder._id,
          entryType: 'CREDIT',
          title: `Order ${order.orderNumber} (${customerProfile?.fullName ?? 'Customer'})`,
          subtitle: `Customer ₹${shopOrder.subtotal} • Fee ₹${shopOrder.platformCommission} • Pending`,
          grossAmount: shopOrder.subtotal,
          platformFee: shopOrder.platformCommission,
          netAmount: shopOrder.netShopAmount,
          bankAccountMasked: vendor.bankAccountMasked,
          status: 'PENDING',
        });

        await notificationsService.createAndQueue({
          userId: String(vendor.userId),
          title: `New Order ${order.orderNumber}`,
          body: `Received ₹${shopOrder.subtotal} order for ${shop.name}.`,
          category: 'NEW_ORDER',
        });
      }

      // Notify vendor ONLY when customer places an order
      emitSocketEvent(`shop:${String(shop._id)}`, 'order:created', {
        orderId: String(order._id),
        shopOrderId: String(shopOrder._id),
        orderNumber: order.orderNumber,
        amount: shopOrder.subtotal,
      });
    }

    if (customer?.userId) {
      await notificationsService.createAndQueue({
        userId: String(customer.userId),
        title: `Order Confirmed ${order.orderNumber}`,
        body: `Your order across ${shopOrders.length} local ${shopOrders.length === 1 ? 'shop' : 'shops'} is confirmed.`,
        category: 'ORDER_CONFIRMED',
      });
      emitSocketEvent(`user:${String(customer.userId)}`, 'order:status_updated', {
        orderId: String(order._id),
        status: 'CONFIRMED',
      });
    }

    emitSocketEvent('admin:operations', 'order:created', {
      orderId: String(order._id),
      orderNumber: order.orderNumber,
      amount: order.payableTotal,
    });

    return order.toObject();
  },

  async provisionDeliveryAssignmentForOrder(orderId: string) {
    const order = await OrderModel.findById(orderId).lean();
    if (!order) return null;
    if (['CANCELLED', 'REFUNDED', 'FAILED'].includes(order.overallStatus)) return null;

    const existingAssignment = await DeliveryAssignmentModel.findOne({
      orderId: order._id,
    }).lean();
    if (existingAssignment) return existingAssignment;

    const shopOrders = await ShopOrderModel.find({
      orderId: order._id,
      status: { $nin: ['CANCELLED', 'REFUNDED', 'FAILED', 'PENDING_PAYMENT'] },
    }).lean();
    if (shopOrders.length === 0) return null;

    const shops = await ShopModel.find({
      _id: { $in: shopOrders.map((so) => so.shopId) },
    }).lean();
    const shopMap = new Map(shops.map((s) => [String(s._id), s]));

    const escapedBuilding = order.buildingName
      .trim()
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const building = escapedBuilding
      ? await BuildingModel.findOne({
          deletedAt: { $exists: false },
          $or: [
            { name: { $regex: escapedBuilding, $options: 'i' } },
            { societyFullName: { $regex: escapedBuilding, $options: 'i' } },
          ],
        }).lean()
      : null;

    const primaryShop = shopMap.get(String(shopOrders[0]?.shopId));
    const routeMetrics = primaryShop
      ? await calculateRouteMetrics(
          { latitude: primaryShop.latitude, longitude: primaryShop.longitude },
          {
            latitude: building?.latitude ?? 12.9748,
            longitude: building?.longitude ?? 77.6416,
          }
        )
      : { distanceKm: 2.2, etaMinutes: 16 };

    const customer = await CustomerModel.findById(order.customerId).lean();
    const customerProfile = customer
      ? await UserProfileModel.findOne({ userId: customer.userId }).lean()
      : null;
    const customerUser = customer
      ? await (await import('@/models')).UserModel.findById(customer.userId).lean()
      : null;

    const assignment = await DeliveryAssignmentModel.create({
      orderId: order._id,
      buildingId: building?._id,
      orderNumber: order.orderNumber,
      tagLabel:
        shopOrders.length > 1
          ? `Multi-Shop • ${shopOrders.length} Stops`
          : order.isGroupOrder
            ? 'Group Deal'
            : 'Express',
      packageSummary: `${shopOrders.length} ${shopOrders.length === 1 ? 'package' : 'packages'} • ${routeMetrics.distanceKm} km`,
      estMinutes: routeMetrics.etaMinutes,
      payoutAmount: roundRupees(40 + routeMetrics.distanceKm * 10),
      totalDistanceKm: routeMetrics.distanceKm,
      dropTitle: `${order.flatLabel}, ${order.buildingName}`,
      dropAddressLine: order.deliveryAddressSnapshot,
      dropCustomerName: customerProfile?.fullName ?? 'Customer',
      dropCustomerPhone: customerUser?.phone ?? '+91 98450 00000',
      dropNote: 'Verify package QR upon handover.',
      dropLat: building?.latitude ?? 12.9748,
      dropLng: building?.longitude ?? 77.6416,
      paymentLabel:
        order.paymentMethod === 'COD'
          ? 'Cash on Delivery'
          : `Paid (${order.paymentMethod})`,
      status: 'PENDING_ACCEPTANCE',
    });

    const stopsToCreate = shopOrders.map((shopOrder, index) => {
      const shop = shopMap.get(String(shopOrder.shopId));
      return {
        assignmentId: assignment._id,
        shopOrderId: shopOrder._id,
        shopId: shopOrder.shopId,
        stopOrder: index + 1,
        stopType: 'PICKUP' as const,
        title: shop?.name ?? 'Local Shop',
        addressLine: shop?.addressLine ?? 'Indiranagar',
        latitude: shop?.latitude ?? 12.9739,
        longitude: shop?.longitude ?? 77.6401,
        distanceKm: 0.6,
      };
    });

    stopsToCreate.push({
      assignmentId: assignment._id,
      shopOrderId: shopOrders[0]._id,
      shopId: shopOrders[0].shopId,
      stopOrder: shopOrders.length + 1,
      stopType: 'DROP' as unknown as 'PICKUP',
      title: `${order.flatLabel}, ${order.buildingName}`,
      addressLine: order.deliveryAddressSnapshot,
      latitude: building?.latitude ?? 12.9748,
      longitude: building?.longitude ?? 77.6416,
      distanceKm: routeMetrics.distanceKm,
    });

    await DeliveryStopModel.insertMany(stopsToCreate);

    const itemsAll = await OrderItemModel.find({
      shopOrderId: { $in: shopOrders.map((so) => so._id) },
    }).lean();

    for (let idx = 0; idx < shopOrders.length; idx++) {
      const shopOrder = shopOrders[idx];
      const pkgItems = itemsAll.filter(
        (i) => String(i.shopOrderId) === String(shopOrder._id)
      );
      const pkg = await DeliveryPackageModel.create({
        assignmentId: assignment._id,
        shopOrderId: shopOrder._id,
        shopId: shopOrder.shopId,
        customerId: order.customerId,
        packageCode: `PKG-${order.orderNumber.replace('#AB-', '')}-0${idx + 1}`,
        description:
          pkgItems.map((i) => `${i.productName} (${i.quantity})`).join(', ') ||
          'Grocery Package',
        pickupVerified: false,
        handoverVerified: false,
      });

      const pickupQr = issueSignedQrToken();
      const handoverQr = issueSignedQrToken();
      await QRTokenModel.insertMany([
        {
          packageId: pkg._id,
          orderId: order._id,
          shopOrderId: shopOrder._id,
          purpose: 'PICKUP',
          tokenHash: pickupQr.tokenHash,
          tokenPrefix: pickupQr.tokenPrefix,
          expiresAt: new Date(Date.now() + 24 * 3600 * 1000),
        },
        {
          packageId: pkg._id,
          orderId: order._id,
          shopOrderId: shopOrder._id,
          purpose: 'HANDOVER',
          tokenHash: handoverQr.tokenHash,
          tokenPrefix: handoverQr.tokenPrefix,
          issuedToUserId: customer?.userId,
          expiresAt: new Date(Date.now() + 24 * 3600 * 1000),
        },
      ]);
    }

    const assignmentPayload = {
      assignmentId: String(assignment._id),
      orderId: String(order._id),
      orderNumber: order.orderNumber,
      payoutAmount: assignment.payoutAmount,
      pickupShop: primaryShop?.name ?? 'Local Kirana',
      dropAddress: order.deliveryAddressSnapshot,
    };

    // Broadcast new delivery request ONLY when vendor marks ready for pickup
    emitSocketEvent('delivery:pool', 'delivery:new_assignment', assignmentPayload);
    emitSocketEvent('admin:operations', 'delivery:new_assignment', assignmentPayload);
    if (building?._id) {
      emitSocketEvent(`building:${String(building._id)}`, 'building:delivery_updated', {
        orderId: String(order._id),
        status: 'READY_FOR_PICKUP',
      });
    }

    const onlinePartners = await DeliveryPartnerModel.find({
      isOnline: true,
      verificationStatus: 'APPROVED',
    })
      .select('userId')
      .limit(20)
      .lean();
    for (const rider of onlinePartners) {
      await notificationsService.createAndQueue({
        userId: String(rider.userId),
        title: `New Delivery Request • ${order.orderNumber}`,
        body: `Pickup from ${primaryShop?.name ?? 'Local Shop'} • Earn ₹${assignment.payoutAmount}.`,
        category: 'DELIVERY_ASSIGNMENT',
      });
    }

    return assignment.toObject();
  },

  async cancelCustomerOrder(params: {
    orderId: string;
    customerId: string;
    actorUserId: string;
    reason?: string;
  }) {
    const order = await OrderModel.findOne({
      _id: params.orderId,
      customerId: params.customerId,
    });

    if (!order) throw new NotFoundError('Order not found');

    if (!canTransitionOrderStatus(order.overallStatus, 'CANCELLED')) {
      throw new BadRequestError(
        `Order in ${order.overallStatus} state cannot be cancelled`
      );
    }

    const previousStatus = order.overallStatus;
    if (previousStatus === 'CANCELLED') {
      return order.toObject();
    }

    order.overallStatus = 'CANCELLED';
    await order.save();

    const childShopOrders = await ShopOrderModel.find({ orderId: order._id });
    const cancelledShopOrderIds = childShopOrders.map((so) => so._id);
    const items = await OrderItemModel.find({
      shopOrderId: { $in: cancelledShopOrderIds },
    }).lean();

    for (const item of items) {
      const updatedInventory = await InventoryModel.findOneAndUpdate(
        { productId: item.productId, shopId: { $in: childShopOrders.map((so) => so.shopId) } },
        { $inc: { stockCount: item.quantity } },
        { new: true }
      );
      if (updatedInventory) {
        if (updatedInventory.isLowStock && updatedInventory.stockCount > updatedInventory.lowStockThreshold) {
          updatedInventory.isLowStock = false;
          await updatedInventory.save();
        }
        await InventoryMovementModel.create({
          inventoryId: updatedInventory._id,
          delta: item.quantity,
          balanceAfter: updatedInventory.stockCount,
          reason: 'CUSTOMER_CANCELLED_RESTOCK',
          referenceId: String(order._id),
          actorUserId: params.actorUserId,
        });
      }
    }

    if (previousStatus !== 'PENDING_PAYMENT') {
      for (const shopOrder of childShopOrders) {
        const shop = await ShopModel.findById(shopOrder.shopId).lean();
        if (shop) {
          const vendor = await VendorModel.findById(shop.vendorId);
          if (vendor) {
            vendor.pendingSettlement = Math.max(
              0,
              roundRupees(vendor.pendingSettlement - shopOrder.netShopAmount)
            );
            vendor.totalRevenue = Math.max(
              0,
              roundRupees(vendor.totalRevenue - shopOrder.subtotal)
            );
            await vendor.save();
          }
          emitSocketEvent(`shop:${String(shop._id)}`, 'order:status_updated', {
            orderId: String(order._id),
            status: 'CANCELLED',
          });
        }
      }
      await VendorSettlementModel.updateMany(
        { orderId: order._id, status: 'PENDING' },
        { $set: { status: 'ON_HOLD' } }
      );
    }

    await ShopOrderModel.updateMany(
      { orderId: order._id },
      { $set: { status: 'CANCELLED' } }
    );

    const assignment = await DeliveryAssignmentModel.findOneAndUpdate(
      { orderId: order._id, status: { $in: ['PENDING_ACCEPTANCE', 'ACCEPTED'] } },
      { $set: { status: 'CANCELLED' } },
      { new: true }
    ).lean();
    if (assignment?.partnerId) {
      emitSocketEvent(`delivery:${String(assignment.partnerId)}`, 'order:status_updated', {
        orderId: String(order._id),
        status: 'CANCELLED',
      });
    }
    if (assignment?.buildingId) {
      emitSocketEvent(`building:${String(assignment.buildingId)}`, 'building:delivery_updated', {
        orderId: String(order._id),
        status: 'CANCELLED',
      });
    }

    await QRTokenModel.updateMany(
      { orderId: order._id, usedAt: { $exists: false } },
      { $set: { revokedAt: new Date() } }
    );

    await OrderStatusHistoryModel.create({
      orderId: order._id,
      fromStatus: previousStatus,
      toStatus: 'CANCELLED',
      changedByUserId: params.actorUserId,
      note: params.reason ?? 'Cancelled by customer',
    });

    emitSocketEvent(`user:${params.actorUserId}`, 'order:status_updated', {
      orderId: String(order._id),
      status: 'CANCELLED',
    });
    emitSocketEvent('admin:operations', 'order:status_updated', {
      orderId: String(order._id),
      status: 'CANCELLED',
    });

    return order.toObject();
  },

  async generateInvoice(orderId: string, customerId: string) {
    const order = await OrderModel.findOne({ _id: orderId, customerId }).lean();
    if (!order) throw new NotFoundError('Order invoice unavailable');

    const shopOrders = await ShopOrderModel.find({ orderId: order._id })
      .populate('shopId')
      .lean();
    const items = await OrderItemModel.find({
      shopOrderId: { $in: shopOrders.map((so) => so._id) },
    }).lean();

    return {
      invoiceNumber: `INV-${order.orderNumber.replace('#AB-', '')}`,
      invoiceDate: order.placedAt.toISOString(),
      orderNumber: order.orderNumber,
      customerAddress: order.deliveryAddressSnapshot,
      regularSubtotal: order.regularSubtotal,
      groupSavingsAmount: order.groupSavingsAmount,
      couponDiscountAmount: order.couponDiscountAmount,
      deliveryFee: order.deliveryFee,
      payableTotal: order.payableTotal,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      items: items.map((i) => ({
        productName: i.productName,
        packLabel: i.packLabel,
        quantity: i.quantity,
        unitPrice: i.unitPrice,
        mrpUnitPrice: i.mrpUnitPrice,
        lineTotal: i.lineTotal,
      })),
    };
  },

  async reorderIntoCart(orderId: string, customerId: string) {
    const shopOrders = await ShopOrderModel.find({ orderId }).lean();
    if (shopOrders.length === 0) throw new NotFoundError('Order not found');

    const items = await OrderItemModel.find({
      shopOrderId: { $in: shopOrders.map((so) => so._id) },
    }).lean();

    let cart = await CartModel.findOne({ customerId });
    if (!cart) {
      cart = await CartModel.create({ customerId });
    }

    const existingCartItems = await CartItemModel.find({ cartId: cart._id }).lean();
    const existingMap = new Map(
      existingCartItems.map((ci) => [`${String(ci.productId)}_${String(ci.shopId)}`, ci])
    );

    for (const item of items) {
      const shopOrder = shopOrders.find((so) => String(so._id) === String(item.shopOrderId));
      if (!shopOrder) continue;

      const key = `${String(item.productId)}_${String(shopOrder.shopId)}`;
      const existing = existingMap.get(key);

      if (existing) {
        await CartItemModel.findByIdAndUpdate(existing._id, {
          $inc: { quantity: item.quantity },
        });
      } else {
        await CartItemModel.create({
          cartId: cart._id,
          productId: item.productId,
          shopId: shopOrder.shopId,
          quantity: item.quantity,
          isGroupDeal: item.isGroupDeal,
          groupCampaignId: item.groupCampaignId,
        });
      }
    }

    return cartService.getComputedCart(customerId);
  },
};
