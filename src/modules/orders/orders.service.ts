import { env } from '@/config/env';
import {
  canTransitionOrderStatus,
  type OrderStatus,
  type PaymentMethod,
} from '@/constants/domainRules';
import { calculateRouteMetrics } from '@/integrations/maps/googleMapsAdapter';
import { createRazorpayPaymentOrder } from '@/integrations/razorpay/razorpayAdapter';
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
  ForbiddenError,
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

      const statusDisplay: Record<
        string,
        'Confirmed' | 'Preparing' | 'Out for Delivery' | 'Delivered'
      > = {
        DELIVERED: 'Delivered',
        OUT_FOR_DELIVERY: 'Out for Delivery',
        PICKED_UP: 'Out for Delivery',
        PREPARING: 'Preparing',
        ACCEPTED: 'Preparing',
        READY_FOR_PICKUP: 'Preparing',
      };

      const shopNames = childShopOrders
        .map((so) => {
          const shop = so.shopId as unknown as { name?: string };
          return shop?.name;
        })
        .filter(Boolean);

      return {
        id: String(order._id),
        orderNumber: order.orderNumber,
        shopSummary: shopNames.join(' + ') || 'Sharma Grocery',
        itemsSummary:
          items.map((i) => `${i.productName} (${i.quantity})`).join(' + ') || 'Grocery Order',
        totalAmount: order.payableTotal,
        savingsAmount: order.groupSavingsAmount,
        status: statusDisplay[order.overallStatus] ?? 'Confirmed',
        rawStatus: order.overallStatus,
        paymentStatus: order.paymentStatus,
        placedAtText: order.placedAt.toLocaleDateString('en-IN', {
          day: '2-digit',
          month: 'short',
        }),
        paymentLabel:
          order.paymentStatus === 'CAPTURED'
            ? `Paid (${order.paymentMethod})`
            : order.paymentMethod,
        isGroupOrder: order.isGroupOrder,
        shopOrdersCount: childShopOrders.length,
        packagesCount: orderPackages.length,
      };
    });
  },

  async getOrderDetails(orderId: string, customerId?: string, allowAdmin = false) {
    const order = await OrderModel.findById(orderId).lean();
    if (!order) throw new NotFoundError('Order not found');
    if (!allowAdmin && customerId && String(order.customerId) !== customerId) {
      throw new ForbiddenError('Access denied for this order');
    }

    const [shopOrders, history, payments, assignments, packages] = await Promise.all([
      ShopOrderModel.find({ orderId: order._id }).populate('shopId').lean(),
      OrderStatusHistoryModel.find({ orderId: order._id }).sort({ createdAt: 1 }).lean(),
      PaymentModel.find({ orderId: order._id }).lean(),
      DeliveryAssignmentModel.find({ orderId: order._id }).lean(),
      DeliveryPackageModel.find({
        customerId: order.customerId,
      }).lean(),
    ]);

    const items = await OrderItemModel.find({
      shopOrderId: { $in: shopOrders.map((so) => so._id) },
    }).lean();

    const matchingPackages = packages.filter((pkg) =>
      shopOrders.some((so) => String(so._id) === String(pkg.shopOrderId))
    );

    return {
      order,
      shopOrders: shopOrders.map((so) => ({
        ...so,
        items: items.filter((i) => String(i.shopOrderId) === String(so._id)),
      })),
      statusHistory: history,
      payments,
      deliveryAssignments: assignments,
      packages: matchingPackages,
    };
  },

  async generateInvoice(orderId: string, customerId: string) {
    const details = await this.getOrderDetails(orderId, customerId);
    const { order, shopOrders } = details;
    return {
      invoiceNumber: `INV-${order.orderNumber.replace('#', '')}`,
      issuedAt: order.placedAt.toISOString(),
      orderNumber: order.orderNumber,
      customerDeliveryAddress: order.deliveryAddressSnapshot,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      lineGroups: shopOrders.map((so) => {
        const shop = so.shopId as unknown as { name?: string; addressLine?: string };
        return {
          shopName: shop?.name ?? 'Local Shop',
          shopAddress: shop?.addressLine ?? '',
          vendorOrderNumber: so.vendorOrderNumber,
          subtotal: so.subtotal,
          items: so.items,
        };
      }),
      totals: {
        regularSubtotal: order.regularSubtotal,
        groupSavingsAmount: order.groupSavingsAmount,
        couponDiscountAmount: order.couponDiscountAmount,
        deliveryFee: order.deliveryFee,
        payableTotal: order.payableTotal,
      },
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
        const payment = await PaymentModel.findOne({ orderId: existingOrder._id }).lean();
        return {
          order: existingOrder,
          payment,
          gatewayOrder: payment?.razorpayOrderId
            ? {
                gatewayOrderId: payment.razorpayOrderId,
                amountPaise: Math.round(payment.amount * 100),
                currency: payment.currency,
              }
            : null,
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

    // Atomic stock deduction with clean rollback on failure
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

        await InventoryMovementModel.create({
          inventoryId: updatedInventory._id,
          delta: -line.quantity,
          balanceAfter: updatedInventory.stockCount,
          reason: 'ORDER_CHECKOUT',
          actorUserId: params.actorUserId,
        });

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
    const orderNumber = `#AB-${Math.floor(8500 + Math.random() * 1499)}`;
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

    // Group lines by shop to build isolated ShopOrder records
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

    order.overallStatus = 'CONFIRMED';
    await order.save();

    await ShopOrderModel.updateMany(
      { orderId: order._id },
      { $set: { status: 'CONFIRMED' } }
    );

    const [shopOrders, customer] = await Promise.all([
      ShopOrderModel.find({ orderId: order._id }).lean(),
      CustomerModel.findById(order.customerId).lean(),
    ]);

    if (customer) {
      await CustomerModel.findByIdAndUpdate(customer._id, {
        $inc: { ordersCount: 1, totalSpent: order.payableTotal },
      });
    }

    // Clear cart after confirmed order
    const cart = await CartModel.findOne({ customerId: order.customerId }).lean();
    if (cart) {
      await CartItemModel.deleteMany({ cartId: cart._id });
      await CartModel.findByIdAndUpdate(cart._id, { $unset: { couponCode: '' } });
    }

    const shops = await ShopModel.find({
      _id: { $in: shopOrders.map((so) => so.shopId) },
    }).lean();
    const shopMap = new Map(shops.map((s) => [String(s._id), s]));

    // Record vendor settlement ledger entries & notify vendors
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

      emitSocketEvent(`shop:${String(shop._id)}`, 'order:created', {
        orderId: String(order._id),
        shopOrderId: String(shopOrder._id),
        orderNumber: order.orderNumber,
        amount: shopOrder.subtotal,
      });
    }

    // Create DeliveryAssignment if not already provisioned
    const existingAssignment = await DeliveryAssignmentModel.findOne({
      orderId: order._id,
    }).lean();

    let resolvedBuildingId: string | undefined;

    if (!existingAssignment) {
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
      if (building) {
        resolvedBuildingId = String(building._id);
      }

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

      const customerUser = customer
        ? await (await import('@/models')).UserModel.findById(customer.userId).lean()
        : null;

      // Eligible partner discovery by online availability + capacity
      const eligiblePartner = await DeliveryPartnerModel.findOne({
        verificationStatus: 'APPROVED',
        isOnline: true,
        isAvailable: true,
      }).lean();

      const assignment = await DeliveryAssignmentModel.create({
        orderId: order._id,
        partnerId: eligiblePartner?._id,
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
            issuedToUserId: eligiblePartner ? eligiblePartner.userId : undefined,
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

      if (eligiblePartner) {
        await notificationsService.createAndQueue({
          userId: String(eligiblePartner.userId),
          title: `New Delivery Assignment ${order.orderNumber}`,
          body: `${shopOrders.length} pickup stop(s) • Earn ₹${assignment.payoutAmount}.`,
          category: 'DELIVERY_ASSIGNMENT',
        });
        emitSocketEvent(`delivery:${String(eligiblePartner._id)}`, 'delivery:assigned', {
          assignmentId: String(assignment._id),
          orderNumber: order.orderNumber,
          payoutAmount: assignment.payoutAmount,
        });
      }
    }

    if (customer?.userId) {
      await notificationsService.createAndQueue({
        userId: String(customer.userId),
        title: `Order Confirmed ${order.orderNumber}`,
        body: `Your order across ${shopOrders.length} local shop(s) is confirmed.`,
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
    if (resolvedBuildingId) {
      emitSocketEvent(`building:${resolvedBuildingId}`, 'building:delivery_updated', {
        orderId: String(order._id),
        orderNumber: order.orderNumber,
        status: 'PENDING_ACCEPTANCE',
      });
    }

    return order.toObject();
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
        `Order in status ${order.overallStatus} cannot be cancelled directly`
      );
    }

    const previousStatus: OrderStatus = order.overallStatus;
    order.overallStatus = 'CANCELLED';
    await order.save();

    const shopOrders = await ShopOrderModel.find({ orderId: order._id }).lean();
    await ShopOrderModel.updateMany(
      { orderId: order._id },
      { $set: { status: 'CANCELLED', rejectionReason: params.reason } }
    );

    const items = await OrderItemModel.find({
      shopOrderId: { $in: shopOrders.map((so) => so._id) },
    }).lean();

    for (const item of items) {
      const inv = await InventoryModel.findOneAndUpdate(
        { productId: item.productId },
        { $inc: { stockCount: item.quantity } },
        { new: true }
      ).lean();
      if (inv) {
        await InventoryMovementModel.create({
          inventoryId: inv._id,
          delta: item.quantity,
          balanceAfter: inv.stockCount,
          reason: 'ORDER_CANCELLED_RESTOCK',
          referenceId: String(order._id),
          actorUserId: params.actorUserId,
        });
      }
    }

    await OrderStatusHistoryModel.create({
      orderId: order._id,
      fromStatus: previousStatus,
      toStatus: 'CANCELLED',
      changedByUserId: params.actorUserId,
      note: params.reason ?? 'Cancelled by customer',
    });

    emitSocketEvent(`order:${String(order._id)}`, 'order:status_updated', {
      orderId: String(order._id),
      status: 'CANCELLED',
    });

    return order.toObject();
  },

  async reorderIntoCart(orderId: string, customerId: string) {
    const details = await this.getOrderDetails(orderId, customerId);
    const { cartService } = await import('@/modules/cart/cart.service');

    for (const shopOrder of details.shopOrders) {
      for (const item of shopOrder.items) {
        await cartService.addItem({
          customerId,
          productId: String(item.productId),
          shopId: String(shopOrder.shopId),
          quantity: item.quantity,
          isGroupDeal: false,
        });
      }
    }

    return cartService.getComputedCart(customerId);
  },
};
