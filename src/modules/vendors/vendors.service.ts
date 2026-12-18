import { canTransitionOrderStatus, type OrderStatus } from '@/constants/domainRules';
import {
  CategoryModel,
  DeliveryAssignmentModel,
  DeliveryPackageModel,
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
import { ordersService } from '@/modules/orders/orders.service';
import { qrService } from '@/modules/qr/qr.service';
import { recordAuditEvent } from '@/services/auditService';
import { emitSocketEvent } from '@/sockets/socketGateway';
import { BadRequestError, ForbiddenError, NotFoundError } from '@/utils/errors';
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
        status: { $nin: ['PENDING_PAYMENT', 'CANCELLED', 'REFUNDED', 'FAILED'] },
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

    const [orderItems, shopPackages] = await Promise.all([
      OrderItemModel.find({
        shopOrderId: { $in: shopOrders.map((so) => so._id) },
      }).lean(),
      DeliveryPackageModel.find({
        shopOrderId: { $in: shopOrders.map((so) => so._id) },
      }).lean(),
    ]);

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

    const groupCampaignIdByShopOrderId = new Map<string, string>();
    for (const item of orderItems) {
      if (item.groupCampaignId) {
        groupCampaignIdByShopOrderId.set(String(item.shopOrderId), String(item.groupCampaignId));
      }
    }
    const groupCampaignIds = Array.from(new Set(groupCampaignIdByShopOrderId.values()));
    const groupCampaignDocs = groupCampaignIds.length
      ? await GroupCampaignModel.find({ _id: { $in: groupCampaignIds } })
          .select('campaignCode')
          .lean()
      : [];
    const groupCampaignCodeById = new Map(
      groupCampaignDocs.map((campaign) => [String(campaign._id), campaign.campaignCode])
    );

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
      const packagesForOrder = shopPackages.filter(
        (pkg) => String(pkg.shopOrderId) === String(shopOrder._id)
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
            : parent?.paymentMethod === 'COD'
              ? 'COD'
              : `Pending (${parent?.paymentMethod ?? 'UPI'})`,
        status: ORDER_TO_VENDOR_STATUS[shopOrder.status] ?? 'new',
        rawStatus: shopOrder.status,
        isGroupDeal: shopOrder.isGroupDeal,
        groupCampaignId: groupCampaignIdByShopOrderId.get(String(shopOrder._id)),
        shopOrderIds: [String(shopOrder._id)],
        groupParticipants: [] as Array<{
          shopOrderId: string;
          orderNumber: string;
          name: string;
          flatLabel: string;
          addressLine: string;
          itemsLine: string;
          amount: number;
          paymentStatus: string;
          status: 'new' | 'preparing' | 'ready' | 'done';
        }>,
        flatLabel: parent?.flatLabel ?? '',
        buildingName: parent?.buildingName ?? '',
        packages: packagesForOrder.map((pkg) => ({
          id: String(pkg._id),
          shopOrderId: String(shopOrder._id),
          packageCode: pkg.packageCode,
          pickupVerified: pkg.pickupVerified,
          handoverVerified: pkg.handoverVerified,
        })),
      };
    });

    const groupedOrders: typeof mappedOrders = [];
    const groupBuckets = new Map<string, typeof mappedOrders>();
    for (const order of mappedOrders) {
      if (order.isGroupDeal && order.groupCampaignId) {
        const bucket = groupBuckets.get(order.groupCampaignId) ?? [];
        bucket.push(order);
        groupBuckets.set(order.groupCampaignId, bucket);
      } else {
        groupedOrders.push(order);
      }
    }

    const statusRank: Record<string, number> = {
      new: 0,
      preparing: 1,
      ready: 2,
      done: 3,
    };
    for (const [campaignId, members] of groupBuckets.entries()) {
      const primary = members[0];
      if (!primary) continue;
      const mergedStatus = members.reduce(
        (lowest, member) =>
          (statusRank[member.status] ?? 0) < (statusRank[lowest] ?? 0) ? member.status : lowest,
        primary.status
      );
      const allSamePayment = members.every(
        (member) => member.paymentStatus === primary.paymentStatus
      );
      groupedOrders.push({
        ...primary,
        orderNumber: groupCampaignCodeById.get(campaignId)
          ? `GROUP ${groupCampaignCodeById.get(campaignId)}`
          : `${primary.orderNumber} (Group)`,
        customerName: `${members.length} ${members.length === 1 ? 'resident' : 'residents'} • Group Order`,
        summaryText: `${primary.placedTime} • ${members.length} ${members.length === 1 ? 'order' : 'orders'}`,
        itemsLine: `${members.length} ${members.length === 1 ? 'resident' : 'residents'} • Group Deal`,
        addressLine: primary.buildingName
          ? `${primary.buildingName} • ${members.length} ${members.length === 1 ? 'flat' : 'flats'}`
          : primary.addressLine,
        amount: members.reduce((sum, member) => sum + member.amount, 0),
        paymentStatus: allSamePayment
          ? primary.paymentStatus
          : `${members.filter((member) => member.paymentStatus.startsWith('Paid')).length}/${members.length} paid`,
        status: mergedStatus,
        isGroupDeal: true,
        shopOrderIds: members.flatMap((member) => member.shopOrderIds ?? [member.id]),
        groupParticipants: members.map((member) => ({
          shopOrderId: member.id,
          orderNumber: member.orderNumber,
          name: member.customerName,
          flatLabel: member.flatLabel,
          addressLine: member.addressLine,
          itemsLine: member.itemsLine,
          amount: member.amount,
          paymentStatus: member.paymentStatus,
          status: member.status,
        })),
        packages: members.flatMap((member) => member.packages ?? []),
      });
    }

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
      todaySales: todayOrdersRevenue,
      availableBalance: vendor.availableBalance,
      pendingSettlement: vendor.pendingSettlement,
      totalRevenue: vendor.totalRevenue,
      orders: groupedOrders,
      products: mappedProducts,
      deals: mappedDeals,
      hourlySales: [],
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

    if (shopOrder.status === 'PENDING_PAYMENT') {
      throw new BadRequestError('Order payment has not been confirmed yet');
    }

    const previousStatus = shopOrder.status;
    const nextOrderStatus = VENDOR_TO_ORDER_STATUS[params.status];
    if (!canTransitionOrderStatus(previousStatus, nextOrderStatus)) {
      throw new BadRequestError(
        `Cannot transition vendor order from ${previousStatus} to ${nextOrderStatus}`
      );
    }

    if (params.status === 'done') {
      const packages = await DeliveryPackageModel.find({ shopOrderId: shopOrder._id }).lean();
      if (packages.length === 0 || packages.some((pkg) => !pkg.pickupVerified)) {
        throw new BadRequestError(
          'Delivery partner must accept and scan the shop pickup QR before handover is complete'
        );
      }
    }

    shopOrder.status = nextOrderStatus;
    await shopOrder.save();

    const siblingOrders = await ShopOrderModel.find({
      orderId: shopOrder.orderId,
      status: { $nin: ['CANCELLED', 'REFUNDED', 'FAILED'] },
    }).lean();

    const parentCurrent = await OrderModel.findById(shopOrder.orderId)
      .populate('customerId')
      .lean();

    const deliveryLockedStatuses = new Set([
      'ASSIGNED_FOR_DELIVERY',
      'PICKED_UP',
      'OUT_FOR_DELIVERY',
      'DELIVERED',
    ]);
    let aggregatedParentStatus: OrderStatus = nextOrderStatus;
    if (parentCurrent && deliveryLockedStatuses.has(parentCurrent.overallStatus)) {
      aggregatedParentStatus = parentCurrent.overallStatus;
    } else if (siblingOrders.length > 1) {
      const stageOrder: OrderStatus[] = [
        'CONFIRMED',
        'ACCEPTED',
        'PREPARING',
        'READY_FOR_PICKUP',
        'ASSIGNED_FOR_DELIVERY',
        'PICKED_UP',
      ];
      let earliestIndex = stageOrder.indexOf(nextOrderStatus);
      for (const sibling of siblingOrders) {
        const idx = stageOrder.indexOf(sibling.status);
        if (idx !== -1 && (earliestIndex === -1 || idx < earliestIndex)) {
          earliestIndex = idx;
        }
      }
      if (earliestIndex !== -1) {
        aggregatedParentStatus = stageOrder[earliestIndex];
      }
    }

    if (!parentCurrent || parentCurrent.overallStatus !== aggregatedParentStatus) {
      await OrderModel.findByIdAndUpdate(shopOrder.orderId, {
        $set: { overallStatus: aggregatedParentStatus },
      });
    }

    await OrderStatusHistoryModel.create({
      orderId: shopOrder.orderId,
      shopOrderId: shopOrder._id,
      fromStatus: previousStatus,
      toStatus: nextOrderStatus,
      changedByUserId: params.actorUserId,
    });

    const customer = parentCurrent?.customerId as unknown as { userId?: unknown } | undefined;

    if (customer?.userId) {
      await notificationsService.createAndQueue({
        userId: String(customer.userId),
        title: `Order ${parentCurrent?.orderNumber ?? ''} updated`,
        body: `${shop.name} updated order status to ${nextOrderStatus.replace(/_/g, ' ')}.`,
        category: 'ORDER_UPDATE',
      });
      emitSocketEvent(`user:${String(customer.userId)}`, 'order:status_updated', {
        orderId: String(shopOrder.orderId),
        shopOrderId: String(shopOrder._id),
        status: aggregatedParentStatus,
      });
    }

    let buildingIdToNotify: string | undefined;
    if (nextOrderStatus === 'READY_FOR_PICKUP') {
      const assignment = await ordersService.provisionDeliveryAssignmentForOrder(
        String(shopOrder.orderId)
      );
      if (assignment?.buildingId) {
        buildingIdToNotify = String(assignment.buildingId);
      }
    } else {
      const existingAssignment = await DeliveryAssignmentModel.findOne({
        orderId: shopOrder.orderId,
      })
        .select('buildingId')
        .lean();
      if (existingAssignment?.buildingId) {
        buildingIdToNotify = String(existingAssignment.buildingId);
      }
    }

    const socketPayload = {
      orderId: String(shopOrder.orderId),
      shopOrderId: String(shopOrder._id),
      status: aggregatedParentStatus,
    };
    emitSocketEvent(`order:${String(shopOrder.orderId)}`, 'order:status_updated', socketPayload);
    emitSocketEvent('admin:operations', 'order:status_updated', socketPayload);
    if (buildingIdToNotify) {
      emitSocketEvent(
        `building:${buildingIdToNotify}`,
        'building:delivery_updated',
        socketPayload
      );
    }

    return shopOrder.toObject();
  },

  async getPickupQrForShopOrder(params: {
    vendorId: string;
    actorUserId: string;
    shopOrderId: string;
  }) {
    const { shop } = await this.getOwnedShop(params.vendorId);
    const shopOrder = await ShopOrderModel.findById(params.shopOrderId).lean();
    if (!shopOrder) throw new NotFoundError('Vendor order not found');
    if (String(shopOrder.shopId) !== String(shop._id)) {
      throw new ForbiddenError('Cannot access QR code belonging to another shop');
    }

    let pkg = await DeliveryPackageModel.findOne({ shopOrderId: shopOrder._id }).lean();
    if (!pkg) {
      await ordersService.provisionDeliveryAssignmentForOrder(String(shopOrder.orderId));
      pkg = await DeliveryPackageModel.findOne({ shopOrderId: shopOrder._id }).lean();
    }
    if (!pkg) {
      throw new NotFoundError('Delivery package not yet provisioned for this order');
    }

    return qrService.issueFreshPackageToken({
      packageId: String(pkg._id),
      purpose: 'PICKUP',
      actorUserId: params.actorUserId,
      actorRole: 'VENDOR',
      vendorId: params.vendorId,
    });
  },

  async rejectVendorOrder(params: {
    vendorId: string;
    actorUserId: string;
    shopOrderId: string;
    reasonCode?: string;
    reason?: string;
  }) {
    const { vendor, shop } = await this.getOwnedShop(params.vendorId);
    const shopOrder = await ShopOrderModel.findById(params.shopOrderId);
    if (!shopOrder) throw new NotFoundError('Vendor order not found');
    if (String(shopOrder.shopId) !== String(shop._id)) {
      throw new ForbiddenError('Cannot reject order belonging to another shop');
    }
    if (shopOrder.status === 'PENDING_PAYMENT') {
      throw new BadRequestError('Order payment has not been confirmed yet');
    }
    if (
      shopOrder.status === 'CANCELLED' ||
      shopOrder.status === 'DELIVERED' ||
      shopOrder.status === 'PICKED_UP' ||
      shopOrder.status === 'OUT_FOR_DELIVERY'
    ) {
      throw new BadRequestError(`Order in ${shopOrder.status} stage cannot be rejected`);
    }

    const previousStatus = shopOrder.status;
    shopOrder.status = 'CANCELLED';
    shopOrder.rejectionReasonCode = params.reasonCode ?? 'OUT_OF_STOCK';
    shopOrder.rejectionReason =
      params.reason ?? `Rejected by vendor (${shopOrder.rejectionReasonCode})`;
    await shopOrder.save();

    const rejectedItems = await OrderItemModel.find({
      shopOrderId: shopOrder._id,
    }).lean();
    for (const item of rejectedItems) {
      const updatedInventory = await InventoryModel.findOneAndUpdate(
        { productId: item.productId, shopId: shop._id },
        { $inc: { stockCount: item.quantity } },
        { new: true }
      );
      if (updatedInventory) {
        if (
          updatedInventory.isLowStock &&
          updatedInventory.stockCount > updatedInventory.lowStockThreshold
        ) {
          updatedInventory.isLowStock = false;
          await updatedInventory.save();
        }
        await InventoryMovementModel.create({
          inventoryId: updatedInventory._id,
          delta: item.quantity,
          balanceAfter: updatedInventory.stockCount,
          reason: 'VENDOR_REJECTED_RESTOCK',
          referenceId: String(shopOrder._id),
          actorUserId: params.actorUserId,
        });
      }
    }

    await VendorModel.findByIdAndUpdate(vendor._id, {
      $set: {
        pendingSettlement: Math.max(
          0,
          roundRupees(vendor.pendingSettlement - shopOrder.netShopAmount)
        ),
        totalRevenue: Math.max(
          0,
          roundRupees(vendor.totalRevenue - shopOrder.subtotal)
        ),
      },
    });
    await VendorSettlementModel.updateMany(
      { shopOrderId: shopOrder._id, status: 'PENDING' },
      { $set: { status: 'ON_HOLD' } }
    );

    const activeSiblings = await ShopOrderModel.countDocuments({
      orderId: shopOrder.orderId,
      status: { $nin: ['CANCELLED', 'REFUNDED', 'FAILED'] },
    });

    const assignment = await DeliveryAssignmentModel.findOne({
      orderId: shopOrder.orderId,
    });
    if (activeSiblings === 0) {
      await OrderModel.findByIdAndUpdate(shopOrder.orderId, {
        $set: { overallStatus: 'CANCELLED' },
      });
      if (assignment && assignment.status !== 'DELIVERED') {
        assignment.status = 'CANCELLED';
        await assignment.save();
      }
      await QRTokenModel.updateMany(
        { orderId: shopOrder.orderId, usedAt: { $exists: false } },
        { $set: { revokedAt: new Date() } }
      );
    } else {
      await DeliveryStopModel.deleteMany({ shopOrderId: shopOrder._id });
      await DeliveryPackageModel.deleteMany({ shopOrderId: shopOrder._id });
      await QRTokenModel.updateMany(
        { shopOrderId: shopOrder._id, usedAt: { $exists: false } },
        { $set: { revokedAt: new Date() } }
      );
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
        title: `Order Item Rejected • ${parentOrder?.orderNumber ?? ''}`,
        body: `${shop.name} could not fulfil your items: ${shopOrder.rejectionReason}`,
        category: 'ORDER_CANCELLED',
      });
      emitSocketEvent(`user:${String(customer.userId)}`, 'order:status_updated', {
        orderId: String(shopOrder.orderId),
        status: activeSiblings === 0 ? 'CANCELLED' : parentOrder?.overallStatus,
      });
    }

    emitSocketEvent(`order:${String(shopOrder.orderId)}`, 'vendor_order_rejected', {
      orderId: String(shopOrder.orderId),
      shopOrderId: String(shopOrder._id),
      reasonCode: shopOrder.rejectionReasonCode,
      reason: shopOrder.rejectionReason,
    });
    emitSocketEvent('admin:operations', 'order:status_updated', {
      orderId: String(shopOrder.orderId),
      status: activeSiblings === 0 ? 'CANCELLED' : parentOrder?.overallStatus,
    });
    if (assignment?.partnerId) {
      emitSocketEvent(`delivery:${String(assignment.partnerId)}`, 'order:status_updated', {
        orderId: String(shopOrder.orderId),
        status: activeSiblings === 0 ? 'CANCELLED' : parentOrder?.overallStatus,
      });
    }
    if (assignment?.buildingId) {
      emitSocketEvent(
        `building:${String(assignment.buildingId)}`,
        'building:delivery_updated',
        {
          orderId: String(shopOrder.orderId),
          status: activeSiblings === 0 ? 'CANCELLED' : parentOrder?.overallStatus,
        }
      );
    }

    return shopOrder.toObject();
  },

  async toggleShopOpen(vendorId: string, isOpen?: boolean) {
    const { shop } = await this.getOwnedShop(vendorId);
    const nextOpenState = isOpen !== undefined ? isOpen : !shop.isOpen;

    if (nextOpenState === false) {
      const activeProcessingOrders = await ShopOrderModel.exists({
        shopId: shop._id,
        status: { $in: ['CONFIRMED', 'ACCEPTED', 'PREPARING', 'PACKED', 'READY_FOR_PICKUP'] },
      });

      if (activeProcessingOrders) {
        throw new BadRequestError(
          'You cannot close your shop while you have active processing orders. Complete handover or cancel current orders first.'
        );
      }
    }

    const updatedShop = await ShopModel.findByIdAndUpdate(
      shop._id,
      { $set: { isOpen: nextOpenState } },
      { new: true }
    ).lean();

    emitSocketEvent(`shop:${String(shop._id)}`, 'shop:status_updated', {
      shopId: String(shop._id),
      isOpen: nextOpenState,
    });

    return updatedShop;
  },

  async requestBalanceWithdrawal(vendorId: string) {
    const { vendor, shop } = await this.getOwnedShop(vendorId);
    if ((vendor.balanceDue ?? 0) > 0) {
      throw new BadRequestError(
        'Outstanding refund balance must be cleared before withdrawal'
      );
    }

    const updatedVendor = await VendorModel.findOneAndUpdate(
      { _id: vendor._id, availableBalance: { $gt: 0 }, balanceDue: { $not: { $gt: 0 } } },
      { $set: { availableBalance: 0 } },
      { new: false }
    ).lean();

    if (!updatedVendor || updatedVendor.availableBalance <= 0) {
      throw new BadRequestError('No available settlement balance to withdraw');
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

  async updateBankDetails(params: {
    vendorId: string;
    accountHolderName: string;
    bankName: string;
    accountNumber: string;
    ifscCode: string;
    branchName?: string;
    accountType?: 'SAVINGS' | 'CURRENT';
  }) {
    const vendor = await VendorModel.findById(params.vendorId);
    if (!vendor) throw new NotFoundError('Vendor profile not found');

    const lastFour = params.accountNumber.slice(-4);
    const bankAccountMasked = `${params.bankName.trim()} ••${lastFour}`;

    vendor.accountHolderName = params.accountHolderName.trim();
    vendor.bankName = params.bankName.trim();
    vendor.ifscCode = params.ifscCode.trim().toUpperCase();
    vendor.branchName = params.branchName?.trim();
    vendor.accountType = params.accountType ?? 'SAVINGS';
    vendor.bankVerificationStatus = 'VERIFIED';
    vendor.bankAccountMasked = bankAccountMasked;

    await vendor.save();

    await recordAuditEvent({
      actorUserId: String(vendor.userId),
      actorRole: 'VENDOR',
      action: 'VENDOR_BANK_DETAILS_UPDATED',
      resourceType: 'Vendor',
      resourceId: String(vendor._id),
      details: { bankAccountMasked, ifscCode: vendor.ifscCode },
    });

    return {
      vendorId: String(vendor._id),
      accountHolderName: vendor.accountHolderName,
      bankName: vendor.bankName,
      ifscCode: vendor.ifscCode,
      branchName: vendor.branchName,
      accountType: vendor.accountType,
      bankVerificationStatus: vendor.bankVerificationStatus,
      bankAccountMasked: vendor.bankAccountMasked,
    };
  },
};
