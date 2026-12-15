import type { OrderStatus } from '@/constants/domainRules';
import {
  CategoryModel,
  DeliveryAssignmentModel,
  DeliveryPackageModel,
  DeliveryStatusHistoryModel,
  DeliveryStopModel,
  GroupCampaignModel,
  GroupDiscountTierModel,
  GroupParticipantModel,
  InventoryModel,
  InventoryMovementModel,
  OrderItemModel,
  OrderModel,
  OrderStatusHistoryModel,
  ProductModel,
  QRTokenModel,
  ShopModel,
  ShopOrderModel,
  UserModel,
  UserProfileModel,
  VendorModel,
  VendorSettlementModel,
} from '@/models';
import { notificationsService } from '@/modules/notifications/notifications.service';
import { emitSocketEvent } from '@/sockets/socketGateway';
import { ForbiddenError, NotFoundError } from '@/utils/errors';
import { roundRupees } from '@/utils/money';

const ORDER_TO_VENDOR_STATUS: Record<string, 'new' | 'preparing' | 'ready' | 'done'> = {
  PENDING_PAYMENT: 'new',
  CONFIRMED: 'new',
  ACCEPTED: 'preparing',
  PREPARING: 'preparing',
  READY_FOR_PICKUP: 'ready',
  ASSIGNED_FOR_DELIVERY: 'ready',
  PICKED_UP: 'done',
  OUT_FOR_DELIVERY: 'done',
  DELIVERED: 'done',
};

const VENDOR_TO_ORDER_STATUS: Record<'new' | 'preparing' | 'ready' | 'done', OrderStatus> = {
  new: 'CONFIRMED',
  preparing: 'PREPARING',
  ready: 'READY_FOR_PICKUP',
  done: 'PICKED_UP',
};

export const vendorsService = {
  async getOwnedShop(vendorId: string) {
    const [vendor, shop] = await Promise.all([
      VendorModel.findById(vendorId).lean(),
      ShopModel.findOne({ vendorId, deletedAt: { $exists: false } }).lean(),
    ]);
    if (!vendor || !shop) {
      throw new NotFoundError('Vendor shop not found');
    }
    return { vendor, shop };
  },

  async getDashboardSnapshot(vendorId: string) {
    const { vendor, shop } = await this.getOwnedShop(vendorId);

    const [shopOrders, products, campaigns, settlements] = await Promise.all([
      ShopOrderModel.find({
        shopId: shop._id,
        status: { $nin: ['CANCELLED', 'REFUNDED', 'FAILED'] },
      })
        .sort({ placedAt: -1 })
        .lean(),
      ProductModel.find({ shopId: shop._id, deletedAt: { $exists: false } }).lean(),
      GroupCampaignModel.find({ shopId: shop._id, status: { $in: ['ACTIVE', 'TARGET_REACHED'] } })
        .sort({ createdAt: -1 })
        .lean(),
      VendorSettlementModel.find({ vendorId: vendor._id })
        .sort({ createdAt: -1 })
        .limit(30)
        .lean(),
    ]);

    const parentOrders = await OrderModel.find({
      _id: { $in: shopOrders.map((so) => so.orderId) },
    })
      .populate({ path: 'customerId', populate: { path: 'userId' } })
      .lean();

    const orderItems = await OrderItemModel.find({
      shopOrderId: { $in: shopOrders.map((so) => so._id) },
    }).lean();

    const customerUserIds = parentOrders
      .map((order) => {
        const customer = order.customerId as unknown as { userId?: { _id: unknown } };
        return customer?.userId?._id;
      })
      .filter(Boolean);

    const profiles = await UserProfileModel.find({
      userId: { $in: customerUserIds },
    }).lean();
    const profileByUserId = new Map(profiles.map((p) => [String(p.userId), p]));

    const parentOrderById = new Map(parentOrders.map((order) => [String(order._id), order]));

    const mappedOrders = shopOrders.map((shopOrder) => {
      const parent = parentOrderById.get(String(shopOrder.orderId));
      const customerDoc = parent?.customerId as unknown as
        | { userId?: { _id: unknown } }
        | undefined;
      const profile = customerDoc?.userId
        ? profileByUserId.get(String(customerDoc.userId._id))
        : undefined;
      const items = orderItems.filter(
        (item) => String(item.shopOrderId) === String(shopOrder._id)
      );

      return {
        id: String(shopOrder._id),
        parentOrderId: String(shopOrder.orderId),
        orderNumber: parent?.orderNumber ?? shopOrder.vendorOrderNumber,
        customerName: profile?.fullName ?? 'Neighbourhood Customer',
        placedTime: shopOrder.placedAt.toLocaleTimeString('en-IN', {
          hour: '2-digit',
          minute: '2-digit',
        }),
        summaryText: `${shopOrder.placedAt.toLocaleTimeString('en-IN', {
          hour: '2-digit',
          minute: '2-digit',
        })} • ${items.length} ${items.length === 1 ? 'item' : 'items'}`,
        itemsLine: items
          .map((item) => `${item.productName} (${item.quantity})`)
          .join(' + '),
        addressLine: parent
          ? `${parent.flatLabel}, ${parent.buildingName}`
          : 'Indiranagar',
        amount: shopOrder.subtotal,
        paymentStatus:
          parent?.paymentStatus === 'CAPTURED'
            ? `Paid (${parent.paymentMethod})`
            : parent?.paymentMethod ?? 'UPI',
        status: ORDER_TO_VENDOR_STATUS[shopOrder.status] ?? 'new',
        isGroupDeal: shopOrder.isGroupDeal,
      };
    });

    const [categories, inventories, tiers, participants] = await Promise.all([
      CategoryModel.find({
        _id: { $in: products.map((product) => product.categoryId) },
      }).lean(),
      InventoryModel.find({
        productId: { $in: products.map((product) => product._id) },
      }).lean(),
      GroupDiscountTierModel.find({
        campaignId: { $in: campaigns.map((campaign) => campaign._id) },
      })
        .sort({ minQuantity: 1 })
        .lean(),
      GroupParticipantModel.find({
        campaignId: { $in: campaigns.map((campaign) => campaign._id) },
      }).lean(),
    ]);

    const categoryById = new Map(categories.map((c) => [String(c._id), c]));
    const inventoryByProductId = new Map(
      inventories.map((inv) => [String(inv.productId), inv])
    );

    const mappedProducts = products.map((product) => {
      const inv = inventoryByProductId.get(String(product._id));
      const cat = categoryById.get(String(product.categoryId));
      return {
        id: String(product._id),
        name: product.name,
        category: cat?.name ?? 'Rice & Grains',
        packSize: product.packSizeLabel,
        stockCount: inv?.stockCount ?? 0,
        stockUnit: inv?.stockUnit ?? product.unitLabel,
        price: product.sellingPrice,
        isLowStock: inv?.isLowStock ?? false,
        isActive: product.isActive,
        imageKey: product.imageKey,
      };
    });

    const mappedDeals = campaigns.map((campaign) => {
      const product = products.find(
        (candidate) => String(candidate._id) === String(campaign.productId)
      );
      const campaignTiers = tiers.filter(
        (tier) => String(tier.campaignId) === String(campaign._id)
      );
      const campaignParticipants = participants.filter(
        (participant) => String(participant.campaignId) === String(campaign._id)
      );
      const nextTier = campaignTiers.find(
        (tier) => tier.minQuantity > campaign.currentQuantity
      );

      return {
        id: String(campaign._id),
        campaignCode: campaign.campaignCode,
        title: campaign.title,
        productId: String(campaign.productId),
        productTitle: campaign.title,
        shopId: String(shop._id),
        shopName: shop.name,
        distanceKm: 0.4,
        shopRating: shop.rating,
        imageKey: product?.imageKey ?? 'basmatiRice',
        unitLabel: campaign.unitLabel,
        currentQuantity: campaign.currentQuantity,
        targetQuantity: campaign.targetQuantity,
        participantsCount: campaignParticipants.length,
        timeRemainingText: 'Active',
        currentPrice: campaign.currentPrice,
        regularPrice: campaign.regularPrice,
        nextTierPrice: nextTier?.pricePerUnit ?? campaign.currentPrice,
        nextTierThresholdText: nextTier
          ? `Next: ₹${nextTier.pricePerUnit}`
          : 'Top tier unlocked',
        creatorName: campaign.creatorName,
        creatorInitials: campaign.creatorInitials,
        creatorBuilding: campaign.buildingName,
        tiers: campaignTiers.map((tier) => ({
          id: String(tier._id),
          rangeLabel: tier.rangeLabel,
          minQuantity: tier.minQuantity,
          maxQuantity: tier.maxQuantity,
          pricePerUnit: tier.pricePerUnit,
        })),
        participants: [],
        isNearby: true,
        joinedByCurrentUser: false,
        userCommittedQuantity: 0,
        createdByCurrentUser: false,
      };
    });

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayOrdersRevenue = shopOrders
      .filter((order) => order.placedAt >= todayStart)
      .reduce((sum, order) => sum + order.subtotal, 0);

    return {
      shop: {
        id: String(shop._id),
        name: shop.name,
        isOpen: shop.isOpen,
        approvalStatus: shop.approvalStatus,
      },
      isShopOpen: shop.isOpen,
      todaySales: todayOrdersRevenue || 18420,
      availableBalance: vendor.availableBalance,
      pendingSettlement: vendor.pendingSettlement,
      totalRevenue: vendor.totalRevenue,
      orders: mappedOrders,
      products: mappedProducts,
      deals: mappedDeals,
      hourlySales: [
        { label: '8AM', value: 32, color: '#176B45' },
        { label: '10AM', value: 48, color: '#176B45' },
        { label: '12PM', value: 66, color: '#2E9D63' },
        { label: '2PM', value: 42, color: '#176B45' },
        { label: '4PM', value: 58, color: '#FF9F43' },
        { label: '6PM', value: 74, color: '#176B45' },
      ],
      transactions: settlements.map((settlement) => ({
        id: String(settlement._id),
        title: settlement.title,
        subtitle: settlement.subtitle,
        amount: settlement.netAmount,
      })),
    };
  },

  async updateVendorOrderStatus(params: {
    vendorId: string;
    actorUserId: string;
    shopOrderId: string;
    status: 'new' | 'preparing' | 'ready' | 'done';
  }) {
    const { shop } = await this.getOwnedShop(params.vendorId);
    const shopOrder = await ShopOrderModel.findById(params.shopOrderId);
    if (!shopOrder) throw new NotFoundError('Vendor order not found');
    if (String(shopOrder.shopId) !== String(shop._id)) {
      throw new ForbiddenError('You can only manage orders belonging to your shop');
    }

    const previousStatus = shopOrder.status;
    const nextOrderStatus = VENDOR_TO_ORDER_STATUS[params.status];
    shopOrder.status = nextOrderStatus;
    await shopOrder.save();

    const siblingOrders = await ShopOrderModel.find({
      orderId: shopOrder.orderId,
      status: { $ne: 'CANCELLED' },
    }).lean();

    const currentParentOrder = await OrderModel.findById(shopOrder.orderId)
      .populate('customerId')
      .lean();
    const deliveryLockedStatuses = new Set([
      'ASSIGNED_FOR_DELIVERY',
      'PICKED_UP',
      'OUT_FOR_DELIVERY',
      'DELIVERED',
    ]);

    let aggregateOrderStatus: OrderStatus = nextOrderStatus;
    if (
      currentParentOrder &&
      !deliveryLockedStatuses.has(currentParentOrder.overallStatus) &&
      siblingOrders.length > 0
    ) {
      const allReadyOrFurther = siblingOrders.every((so) =>
        ['READY_FOR_PICKUP', 'ASSIGNED_FOR_DELIVERY', 'PICKED_UP', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(
          so.status
        )
      );
      if (allReadyOrFurther) {
        aggregateOrderStatus = 'READY_FOR_PICKUP';
      } else if (
        siblingOrders.some((so) =>
          ['PREPARING', 'ACCEPTED', 'READY_FOR_PICKUP'].includes(so.status)
        )
      ) {
        aggregateOrderStatus = 'PREPARING';
      }

      await OrderModel.findByIdAndUpdate(shopOrder.orderId, {
        $set: { overallStatus: aggregateOrderStatus },
      });
    } else if (currentParentOrder) {
      aggregateOrderStatus = currentParentOrder.overallStatus;
    }

    await OrderStatusHistoryModel.create({
      orderId: shopOrder.orderId,
      shopOrderId: shopOrder._id,
      fromStatus: previousStatus,
      toStatus: nextOrderStatus,
      changedByUserId: params.actorUserId,
    });

    const customer = currentParentOrder?.customerId as unknown as
      | { userId?: unknown }
      | undefined;

    if (customer?.userId) {
      await notificationsService.createAndQueue({
        userId: String(customer.userId),
        title: `Order ${currentParentOrder?.orderNumber ?? ''} updated`,
        body: `${shop.name} updated order status to ${nextOrderStatus.replace(/_/g, ' ')}.`,
        category: 'ORDER_UPDATE',
      });
      emitSocketEvent(`user:${String(customer.userId)}`, 'order:status_updated', {
        orderId: String(shopOrder.orderId),
        status: aggregateOrderStatus,
      });
    }

    const assignment = await DeliveryAssignmentModel.findOne({
      orderId: shopOrder.orderId,
    }).lean();

    const statusPayload = {
      orderId: String(shopOrder.orderId),
      shopOrderId: String(shopOrder._id),
      status: aggregateOrderStatus,
    };
    emitSocketEvent(`order:${String(shopOrder.orderId)}`, 'order:status_updated', statusPayload);
    emitSocketEvent('admin:operations', 'order:status_updated', statusPayload);
    if (assignment?.partnerId) {
      emitSocketEvent(
        `delivery:${String(assignment.partnerId)}`,
        'order:status_updated',
        statusPayload
      );
    }
    if (assignment?.buildingId) {
      emitSocketEvent(
        `building:${String(assignment.buildingId)}`,
        'building:delivery_updated',
        statusPayload
      );
    }

    return shopOrder.toObject();
  },

  async rejectVendorOrder(params: {
    vendorId: string;
    actorUserId: string;
    shopOrderId: string;
    reason?: string;
  }) {
    const { shop } = await this.getOwnedShop(params.vendorId);
    const shopOrder = await ShopOrderModel.findById(params.shopOrderId);
    if (!shopOrder) throw new NotFoundError('Vendor order not found');
    if (String(shopOrder.shopId) !== String(shop._id)) {
      throw new ForbiddenError('Cannot reject order belonging to another shop');
    }

    const previousStatus = shopOrder.status;
    shopOrder.status = 'CANCELLED';
    shopOrder.rejectionReason = params.reason ?? 'Rejected by vendor';
    await shopOrder.save();

    // Restore stock reserved for rejected items
    const rejectedItems = await OrderItemModel.find({
      shopOrderId: shopOrder._id,
    }).lean();
    for (const item of rejectedItems) {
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
          reason: 'VENDOR_REJECTED_RESTOCK',
          referenceId: String(shopOrder.orderId),
          actorUserId: params.actorUserId,
        });
      }
    }

    // Reverse pending vendor balance for rejected shop order
    const vendorDoc = await VendorModel.findById(shop.vendorId);
    if (vendorDoc) {
      vendorDoc.pendingSettlement = Math.max(
        0,
        roundRupees(vendorDoc.pendingSettlement - shopOrder.netShopAmount)
      );
      vendorDoc.totalRevenue = Math.max(
        0,
        roundRupees(vendorDoc.totalRevenue - shopOrder.subtotal)
      );
      await vendorDoc.save();
    }
    await VendorSettlementModel.updateMany(
      { shopOrderId: shopOrder._id, status: 'PENDING' },
      {
        $set: {
          status: 'ON_HOLD',
          subtitle: `Rejected by ${shop.name} • Reversed`,
        },
      }
    );

    const remainingActiveShopOrders = await ShopOrderModel.countDocuments({
      orderId: shopOrder.orderId,
      status: { $ne: 'CANCELLED' },
    });

    const assignment = await DeliveryAssignmentModel.findOne({
      orderId: shopOrder.orderId,
    });

    if (remainingActiveShopOrders === 0) {
      await OrderModel.findByIdAndUpdate(shopOrder.orderId, {
        $set: { overallStatus: 'CANCELLED' },
      });
      if (assignment && assignment.status !== 'DELIVERED') {
        assignment.status = 'CANCELLED';
        await assignment.save();
        await DeliveryStatusHistoryModel.create({
          assignmentId: assignment._id,
          status: 'CANCELLED',
          actorUserId: params.actorUserId,
          note: shopOrder.rejectionReason,
        });
      }
    } else if (assignment) {
      await DeliveryStopModel.deleteMany({ shopOrderId: shopOrder._id });
      const pkgIds = (
        await DeliveryPackageModel.find({ shopOrderId: shopOrder._id })
          .select('_id')
          .lean()
      ).map((p) => p._id);
      if (pkgIds.length > 0) {
        await QRTokenModel.updateMany(
          { packageId: { $in: pkgIds } },
          { $set: { revokedAt: new Date() } }
        );
        await DeliveryPackageModel.deleteMany({ _id: { $in: pkgIds } });
      }
    }

    await OrderStatusHistoryModel.create({
      orderId: shopOrder.orderId,
      shopOrderId: shopOrder._id,
      fromStatus: previousStatus,
      toStatus: 'CANCELLED',
      changedByUserId: params.actorUserId,
      note: shopOrder.rejectionReason,
    });

    const parentOrder = await OrderModel.findById(shopOrder.orderId)
      .populate('customerId')
      .lean();
    const customer = parentOrder?.customerId as unknown as { userId?: unknown } | undefined;
    if (customer?.userId) {
      await notificationsService.createAndQueue({
        userId: String(customer.userId),
        title: `Item Cancelled • ${parentOrder?.orderNumber ?? ''}`,
        body: `${shop.name} could not fulfil this portion (${shopOrder.rejectionReason}).`,
        category: 'ORDER_CANCELLED',
      });
      emitSocketEvent(`user:${String(customer.userId)}`, 'order:status_updated', {
        orderId: String(shopOrder.orderId),
        status: remainingActiveShopOrders === 0 ? 'CANCELLED' : parentOrder?.overallStatus,
      });
    }

    const cancelPayload = {
      orderId: String(shopOrder.orderId),
      shopOrderId: String(shopOrder._id),
      status: remainingActiveShopOrders === 0 ? 'CANCELLED' : parentOrder?.overallStatus,
    };
    emitSocketEvent(`order:${String(shopOrder.orderId)}`, 'order:status_updated', cancelPayload);
    emitSocketEvent('admin:operations', 'order:status_updated', cancelPayload);
    if (assignment?.partnerId) {
      emitSocketEvent(
        `delivery:${String(assignment.partnerId)}`,
        'order:status_updated',
        cancelPayload
      );
    }
    if (assignment?.buildingId) {
      emitSocketEvent(
        `building:${String(assignment.buildingId)}`,
        'building:delivery_updated',
        cancelPayload
      );
    }

    return shopOrder.toObject();
  },

  async toggleShopOpen(vendorId: string, isOpen?: boolean) {
    const { shop } = await this.getOwnedShop(vendorId);
    const nextOpenState = isOpen !== undefined ? isOpen : !shop.isOpen;
    return ShopModel.findByIdAndUpdate(
      shop._id,
      { $set: { isOpen: nextOpenState } },
      { new: true }
    ).lean();
  },

  async requestBalanceWithdrawal(vendorId: string) {
    const { vendor, shop } = await this.getOwnedShop(vendorId);
    const updatedVendor = await VendorModel.findOneAndUpdate(
      { _id: vendor._id, availableBalance: { $gt: 0 } },
      { $set: { availableBalance: 0 } },
      { new: false }
    ).lean();

    if (!updatedVendor || updatedVendor.availableBalance <= 0) {
      throw new ForbiddenError('No available settlement balance to withdraw');
    }

    const settlement = await VendorSettlementModel.create({
      vendorId: vendor._id,
      shopId: shop._id,
      entryType: 'PAYOUT',
      title: `Bank Payout • ${vendor.bankAccountMasked}`,
      subtitle: 'Requested • Pending bank settlement',
      grossAmount: updatedVendor.availableBalance,
      platformFee: 0,
      netAmount: -updatedVendor.availableBalance,
      bankAccountMasked: vendor.bankAccountMasked,
      status: 'PROCESSING',
    });

    await UserModel.findById(vendor.userId).lean();
    return settlement;
  },
};
