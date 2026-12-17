import { env } from '@/config/env';
import {
  BuildingAdminModel,
  BuildingBulkOrderModel,
  InventoryModel,
  InventoryMovementModel,
  ShopModel,
  VendorModel,
  VendorSettlementModel,
} from '@/models';
import { notificationsService } from '@/modules/notifications/notifications.service';
import { emitSocketEvent } from '@/sockets/socketGateway';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '@/utils/errors';
import { calculateCommissionSplit, roundRupees } from '@/utils/money';

interface BulkOrderParticipantLike {
  userId: unknown;
  name: string;
  flatLabel: string;
  quantity: number;
}

interface BulkOrderLike {
  _id: unknown;
  bulkOrderNumber: string;
  buildingId?: unknown;
  buildingName: string;
  campaignId?: unknown;
  campaignCode?: string;
  productId: unknown;
  productName: string;
  packLabel: string;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  participants?: BulkOrderParticipantLike[];
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  acceptedByVendorId?: unknown;
  acceptedByShopId?: unknown;
  acceptedAt?: Date;
  outForDeliveryAt?: Date;
  deliveredAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

function serializeBulkOrder(order: BulkOrderLike) {
  return {
    id: String(order._id),
    bulkOrderNumber: order.bulkOrderNumber,
    buildingId: order.buildingId ? String(order.buildingId) : undefined,
    buildingName: order.buildingName,
    campaignId: order.campaignId ? String(order.campaignId) : undefined,
    campaignCode: order.campaignCode,
    productId: String(order.productId),
    productName: order.productName,
    packLabel: order.packLabel,
    quantity: order.quantity,
    unitPrice: order.unitPrice,
    totalAmount: order.totalAmount,
    status: order.status,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    participants: (order.participants ?? []).map((participant) => ({
      userId: String(participant.userId),
      name: participant.name,
      flatLabel: participant.flatLabel,
      quantity: participant.quantity,
    })),
    acceptedByVendorId: order.acceptedByVendorId
      ? String(order.acceptedByVendorId)
      : undefined,
    acceptedByShopId: order.acceptedByShopId ? String(order.acceptedByShopId) : undefined,
    acceptedAt: order.acceptedAt?.toISOString(),
    outForDeliveryAt: order.outForDeliveryAt?.toISOString(),
    deliveredAt: order.deliveredAt?.toISOString(),
    createdAt: order.createdAt?.toISOString(),
    updatedAt: order.updatedAt?.toISOString(),
  };
}

async function generateUniqueBulkOrderNumber(): Promise<string> {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const candidate = `#BGO-${Math.floor(100000 + Math.random() * 900000)}`;
    if (!(await BuildingBulkOrderModel.exists({ bulkOrderNumber: candidate }))) {
      return candidate;
    }
  }
  return `#BGO-${Date.now()}`;
}

async function notifyStakeholders(
  order: BulkOrderLike,
  title: string,
  body: string
): Promise<void> {
  for (const participant of order.participants ?? []) {
    await notificationsService.createAndQueue({
      userId: String(participant.userId),
      title,
      body,
      category: 'GROUP_DEAL',
      data: { bulkOrderId: String(order._id) },
    });
  }

  if (!order.buildingId) return;
  const admins = await BuildingAdminModel.find({ buildingId: order.buildingId }).lean();
  for (const admin of admins) {
    await notificationsService.createAndQueue({
      userId: String(admin.userId),
      title,
      body,
      category: 'GROUP_DEAL',
      data: { bulkOrderId: String(order._id) },
    });
  }
}

const ALLOWED_STATUS_TRANSITIONS: Record<string, string[]> = {
  ACCEPTED: ['OUT_FOR_DELIVERY', 'DELIVERED'],
  OUT_FOR_DELIVERY: ['DELIVERED'],
};

export const bulkOrdersService = {
  async createFromCampaign(params: {
    campaignId: string;
    buildingId?: string;
    buildingName: string;
    campaignCode: string;
    productId: string;
    productName: string;
    packLabel: string;
    quantity: number;
    unitPrice: number;
    createdByUserId: string;
    participants: Array<{
      userId: string;
      name: string;
      flatLabel: string;
      quantity: number;
    }>;
  }) {
    const existing = await BuildingBulkOrderModel.findOne({
      campaignId: params.campaignId,
    }).lean();
    if (existing) {
      throw new ConflictError('A bulk order already exists for this group campaign');
    }

    const inventory = await InventoryModel.findOne({ productId: params.productId });
    if (!inventory || inventory.stockCount < params.quantity) {
      throw new ConflictError('Insufficient stock to place this building bulk order');
    }

    const reservedUsed = Math.min(inventory.reservedCount ?? 0, params.quantity);
    const updatedInventory = await InventoryModel.findByIdAndUpdate(
      inventory._id,
      { $inc: { stockCount: -params.quantity, reservedCount: -reservedUsed } },
      { new: true }
    ).lean();

    if (updatedInventory) {
      const isLow = updatedInventory.stockCount <= updatedInventory.lowStockThreshold;
      if (isLow !== updatedInventory.isLowStock) {
        await InventoryModel.findByIdAndUpdate(updatedInventory._id, {
          $set: { isLowStock: isLow },
        });
      }
    }

    const totalAmount = roundRupees(params.unitPrice * params.quantity);
    const bulkOrderNumber = await generateUniqueBulkOrderNumber();
    const bulkOrder = await BuildingBulkOrderModel.create({
      bulkOrderNumber,
      ...(params.buildingId ? { buildingId: params.buildingId } : {}),
      buildingName: params.buildingName,
      campaignId: params.campaignId,
      campaignCode: params.campaignCode,
      createdByUserId: params.createdByUserId,
      productId: params.productId,
      productName: params.productName,
      packLabel: params.packLabel,
      quantity: params.quantity,
      unitPrice: params.unitPrice,
      totalAmount,
      participants: params.participants,
      status: 'OPEN',
      paymentMethod: 'COD',
      paymentStatus: 'PENDING',
    });

    if (updatedInventory) {
      await InventoryMovementModel.create({
        inventoryId: updatedInventory._id,
        delta: -params.quantity,
        balanceAfter: updatedInventory.stockCount,
        reason: 'GROUP_BULK_ORDER',
        referenceId: String(bulkOrder._id),
        actorUserId: params.createdByUserId,
      });
    }

    // Send the new bulk order to every approved vendor shop.
    const shops = await ShopModel.find({
      approvalStatus: 'APPROVED',
      isSuspended: { $ne: true },
      deletedAt: { $exists: false },
    }).lean();
    const vendors = await VendorModel.find({
      _id: { $in: shops.map((shop) => shop.vendorId) },
    }).lean();
    const vendorById = new Map(vendors.map((vendor) => [String(vendor._id), vendor]));

    for (const shop of shops) {
      const vendor = vendorById.get(String(shop.vendorId));
      if (!vendor) continue;
      emitSocketEvent(`shop:${String(shop._id)}`, 'bulk_order:new', {
        bulkOrderId: String(bulkOrder._id),
        bulkOrderNumber,
        buildingName: params.buildingName,
        productName: params.productName,
        quantity: params.quantity,
        totalAmount,
      });
      await notificationsService.createAndQueue({
        userId: String(vendor.userId),
        title: `New Building Bulk Order ${bulkOrderNumber}`,
        body: `${params.buildingName} needs ${params.quantity} × ${params.productName} (${params.packLabel}). Open the order to accept it.`,
        category: 'NEW_BULK_ORDER',
        data: { bulkOrderId: String(bulkOrder._id) },
      });
    }

    for (const participant of params.participants) {
      await notificationsService.createAndQueue({
        userId: participant.userId,
        title: `Building Group Order Placed ${bulkOrderNumber}`,
        body: `Your building admin placed the group order for ${params.quantity} × ${params.productName}. Vendors can now accept it.`,
        category: 'GROUP_DEAL',
        data: { bulkOrderId: String(bulkOrder._id) },
      });
    }

    emitSocketEvent('admin:operations', 'bulk_order:new', {
      bulkOrderId: String(bulkOrder._id),
      bulkOrderNumber,
      buildingName: params.buildingName,
      totalAmount,
    });
    if (params.buildingId) {
      emitSocketEvent(`building:${params.buildingId}`, 'bulk_order:status_updated', {
        bulkOrderId: String(bulkOrder._id),
        bulkOrderNumber,
        status: 'OPEN',
      });
    }

    return serializeBulkOrder(bulkOrder as unknown as BulkOrderLike);
  },

  async listForVendor(vendorId: string) {
    const [available, mine] = await Promise.all([
      BuildingBulkOrderModel.find({ status: 'OPEN' }).sort({ createdAt: -1 }).lean(),
      BuildingBulkOrderModel.find({ acceptedByVendorId: vendorId })
        .sort({ acceptedAt: -1, createdAt: -1 })
        .lean(),
    ]);
    return {
      available: available.map((order) =>
        serializeBulkOrder(order as unknown as BulkOrderLike)
      ),
      mine: mine.map((order) => serializeBulkOrder(order as unknown as BulkOrderLike)),
    };
  },

  async listForBuilding(buildingId: string) {
    const orders = await BuildingBulkOrderModel.find({ buildingId })
      .sort({ createdAt: -1 })
      .lean();
    return orders.map((order) => serializeBulkOrder(order as unknown as BulkOrderLike));
  },

  async listAll() {
    const orders = await BuildingBulkOrderModel.find({})
      .sort({ createdAt: -1 })
      .lean();
    return orders.map((order) => serializeBulkOrder(order as unknown as BulkOrderLike));
  },

  async acceptBulkOrder(params: { bulkOrderId: string; vendorId: string }) {
    const vendor = await VendorModel.findById(params.vendorId).lean();
    if (!vendor || vendor.approvalStatus !== 'APPROVED') {
      throw new ForbiddenError('Vendor account is not approved');
    }

    const shop = await ShopModel.findOne({
      vendorId: vendor._id,
      deletedAt: { $exists: false },
    }).lean();
    if (!shop || shop.approvalStatus !== 'APPROVED' || shop.isSuspended) {
      throw new ForbiddenError('Your shop is not approved to accept building bulk orders');
    }

    const existing = await BuildingBulkOrderModel.findById(params.bulkOrderId);
    if (!existing) throw new NotFoundError('Building bulk order not found');

    if (existing.status !== 'OPEN') {
      if (String(existing.acceptedByVendorId) === String(vendor._id)) {
        return serializeBulkOrder(existing as unknown as BulkOrderLike);
      }
      throw new ConflictError('Bulk order is no longer available');
    }

    // Atomic claim: only the first vendor can accept this bulk order.
    const claimed = await BuildingBulkOrderModel.findOneAndUpdate(
      { _id: existing._id, status: 'OPEN' },
      {
        $set: {
          status: 'ACCEPTED',
          acceptedByVendorId: vendor._id,
          acceptedByShopId: shop._id,
          acceptedByUserId: vendor.userId,
          acceptedAt: new Date(),
        },
      },
      { new: true }
    );
    if (!claimed) {
      throw new ConflictError('Bulk order was already accepted by another vendor');
    }

    await notifyStakeholders(
      claimed as unknown as BulkOrderLike,
      `Bulk Order ${claimed.bulkOrderNumber} Accepted`,
      `${shop.name} accepted your building order. The vendor will deliver it directly.`
    );

    const payload = {
      bulkOrderId: String(claimed._id),
      bulkOrderNumber: claimed.bulkOrderNumber,
      status: 'ACCEPTED',
      acceptedByShopId: String(shop._id),
      acceptedByShopName: shop.name,
    };
    if (claimed.buildingId) {
      emitSocketEvent(
        `building:${String(claimed.buildingId)}`,
        'bulk_order:status_updated',
        payload
      );
    }
    emitSocketEvent(`shop:${String(shop._id)}`, 'bulk_order:status_updated', payload);
    emitSocketEvent('admin:operations', 'bulk_order:status_updated', payload);

    return serializeBulkOrder(claimed as unknown as BulkOrderLike);
  },

  async updateBulkOrderStatus(params: {
    bulkOrderId: string;
    vendorId: string;
    status: 'OUT_FOR_DELIVERY' | 'DELIVERED';
  }) {
    const vendor = await VendorModel.findById(params.vendorId);
    if (!vendor) throw new NotFoundError('Vendor not found');

    const order = await BuildingBulkOrderModel.findById(params.bulkOrderId);
    if (!order) throw new NotFoundError('Building bulk order not found');

    if (String(order.acceptedByVendorId) !== String(vendor._id)) {
      throw new ForbiddenError(
        'Only the vendor that accepted this bulk order can update it'
      );
    }

    if (order.status === 'DELIVERED' && params.status === 'DELIVERED') {
      return serializeBulkOrder(order as unknown as BulkOrderLike);
    }

    if (!ALLOWED_STATUS_TRANSITIONS[order.status]?.includes(params.status)) {
      throw new BadRequestError(
        `Cannot change bulk order from ${order.status} to ${params.status}`
      );
    }

    if (params.status === 'OUT_FOR_DELIVERY') {
      order.status = 'OUT_FOR_DELIVERY';
      order.outForDeliveryAt = new Date();
      await order.save();
    } else {
      order.status = 'DELIVERED';
      order.deliveredAt = new Date();
      order.paymentStatus = 'CAPTURED';
      await order.save();

      const { platformCommission, netAmount } = calculateCommissionSplit(
        order.totalAmount,
        env.PLATFORM_COMMISSION_RATE
      );
      const dueOffset = Math.min(vendor.balanceDue ?? 0, netAmount);
      if (dueOffset > 0) {
        vendor.balanceDue = roundRupees((vendor.balanceDue ?? 0) - dueOffset);
      }
      vendor.totalRevenue = roundRupees(vendor.totalRevenue + order.totalAmount);
      vendor.availableBalance = roundRupees(
        vendor.availableBalance + roundRupees(netAmount - dueOffset)
      );
      await vendor.save();

      await VendorSettlementModel.create({
        vendorId: vendor._id,
        shopId: order.acceptedByShopId!,
        entryType: 'CREDIT',
        title: `Bulk Order ${order.bulkOrderNumber} (${order.buildingName})`,
        subtitle: `Building order ₹${order.totalAmount} • Fee ₹${platformCommission} • Settled`,
        grossAmount: order.totalAmount,
        platformFee: platformCommission,
        netAmount,
        bankAccountMasked: vendor.bankAccountMasked,
        status: 'SETTLED',
        settledAt: new Date(),
      });
    }

    const statusLabel =
      params.status === 'OUT_FOR_DELIVERY' ? 'out for delivery' : 'delivered';
    await notifyStakeholders(
      order as unknown as BulkOrderLike,
      `Bulk Order ${order.bulkOrderNumber} ${params.status === 'OUT_FOR_DELIVERY' ? 'Out for Delivery' : 'Delivered'}`,
      `Your building group order is ${statusLabel}.`
    );

    const payload = {
      bulkOrderId: String(order._id),
      bulkOrderNumber: order.bulkOrderNumber,
      status: order.status,
    };
    if (order.buildingId) {
      emitSocketEvent(
        `building:${String(order.buildingId)}`,
        'bulk_order:status_updated',
        payload
      );
    }
    if (order.acceptedByShopId) {
      emitSocketEvent(
        `shop:${String(order.acceptedByShopId)}`,
        'bulk_order:status_updated',
        payload
      );
    }
    emitSocketEvent('admin:operations', 'bulk_order:status_updated', payload);

    return serializeBulkOrder(order as unknown as BulkOrderLike);
  },
};
