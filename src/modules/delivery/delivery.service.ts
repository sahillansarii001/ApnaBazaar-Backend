import {
  DeliveryAssignmentModel,
  DeliveryPackageModel,
  DeliveryPartnerDocumentModel,
  DeliveryPartnerModel,
  DeliveryPayoutModel,
  DeliveryStatusHistoryModel,
  DeliveryStopModel,
  OrderModel,
  OrderStatusHistoryModel,
  PaymentModel,
  ShopModel,
  ShopOrderModel,
  VendorModel,
  VendorSettlementModel,
} from '@/models';
import { notificationsService } from '@/modules/notifications/notifications.service';
import { qrService } from '@/modules/qr/qr.service';
import { emitSocketEvent } from '@/sockets/socketGateway';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '@/utils/errors';
import { roundRupees } from '@/utils/money';

export const deliveryService = {
  async getWorkspaceSnapshot(partnerId: string) {
    const partner = await DeliveryPartnerModel.findById(partnerId).lean();
    if (!partner) throw new NotFoundError('Delivery partner profile not found');

    const [myAssignments, openPoolAssignments, payouts] = await Promise.all([
      DeliveryAssignmentModel.find({
        partnerId: partner._id,
        status: { $nin: ['REJECTED', 'CANCELLED'] },
      })
        .sort({ updatedAt: -1 })
        .lean(),
      partner.isOnline && partner.verificationStatus === 'APPROVED'
        ? DeliveryAssignmentModel.find({
            $or: [{ partnerId: null }, { partnerId: { $exists: false } }],
            status: 'PENDING_ACCEPTANCE',
          })
            .sort({ createdAt: -1 })
            .limit(10)
            .lean()
        : Promise.resolve([]),
      DeliveryPayoutModel.find({ partnerId: partner._id })
        .sort({ createdAt: -1 })
        .limit(30)
        .lean(),
    ]);

    const allAssignments = [...myAssignments, ...openPoolAssignments];
    const pickupShopIds = Array.from(
      new Set(allAssignments.map((a) => String(a._id)))
    );
    const [stops, packages] = await Promise.all([
      DeliveryStopModel.find({
        assignmentId: { $in: pickupShopIds },
      })
        .sort({ stopOrder: 1 })
        .lean(),
      DeliveryPackageModel.find({
        assignmentId: { $in: pickupShopIds },
      }).lean(),
    ]);

    const referencedShops = await ShopModel.find({
      _id: { $in: stops.map((stop) => stop.shopId) },
    })
      .populate({ path: 'vendorId', populate: { path: 'userId', select: 'phone' } })
      .lean();
    const shopPhoneById = new Map(
      referencedShops.map((shop) => {
        const vendor = shop.vendorId as unknown as
          | { userId?: { phone?: string } }
          | undefined;
        return [String(shop._id), vendor?.userId?.phone ?? ''];
      })
    );

    const mappedAssignments = allAssignments.map((assignment) => {
      const assignmentStops = stops.filter(
        (stop) => String(stop.assignmentId) === String(assignment._id)
      );
      const firstPickup = assignmentStops.find((s) => s.stopType === 'PICKUP');
      const assignmentPackages = packages.filter(
        (pkg) => String(pkg.assignmentId) === String(assignment._id)
      );

      const clientStatus: 'new' | 'active' | 'completed' =
        assignment.status === 'DELIVERED'
          ? 'completed'
          : assignment.status === 'PENDING_ACCEPTANCE'
            ? 'new'
            : 'active';

      const tagLabel =
        assignment.status === 'DELIVERED'
          ? 'Delivered'
          : assignment.tagLabel;

      return {
        id: String(assignment._id),
        orderId: String(assignment.orderId),
        orderNumber: assignment.orderNumber,
        tagLabel,
        packageSummary: assignment.packageSummary,
        estMinutes: assignment.estMinutes,
        payoutAmount: assignment.payoutAmount,
        totalDistanceKm: assignment.totalDistanceKm,
        pickupShopName: firstPickup?.title ?? 'Local Kirana',
        pickupShopPhone: firstPickup ? shopPhoneById.get(String(firstPickup.shopId)) ?? '' : '',
        pickupAddressLine: firstPickup?.addressLine ?? 'Indiranagar',
        pickupLatitude: firstPickup?.latitude ?? 12.9784,
        pickupLongitude: firstPickup?.longitude ?? 77.6408,
        pickupDistanceText: `${firstPickup?.distanceKm ?? 0.6} km left`,
        dropTitle: assignment.dropTitle,
        dropAddressLine: assignment.dropAddressLine,
        dropLatitude: assignment.dropLat ?? 12.9716,
        dropLongitude: assignment.dropLng ?? 77.6412,
        dropCustomerName: assignment.dropCustomerName,
        dropCustomerPhone: assignment.dropCustomerPhone,
        dropNote: assignment.dropNote ?? '',
        paymentLabel: assignment.paymentLabel,
        status: clientStatus,
        rawStatus: assignment.status,
        stops: assignmentStops,
        packages: assignmentPackages.map((pkg) => ({
          id: String(pkg._id),
          code: pkg.packageCode,
          description: pkg.description,
          verified: pkg.pickupVerified,
          pickupVerified: pkg.pickupVerified,
          handoverVerified: pkg.handoverVerified,
        })),
      };
    });

    const completedAssignments = mappedAssignments.filter((a) => a.status === 'completed');
    const computedTodayDeliveries = completedAssignments.length;
    const computedTodayEarnings = completedAssignments.reduce((sum, a) => sum + (a.payoutAmount || 0), 0);
    const computedCompletedTrips = completedAssignments.length;
    const computedAvailableBalance = partner.availableBalance;

    const mappedPayouts = payouts.length > 0
      ? payouts.map((entry) => ({
          id: String(entry._id),
          title: entry.title,
          subtitle: entry.subtitle,
          amount: entry.amount,
        }))
      : completedAssignments.map((a) => ({
          id: String(a.id),
          title: `Order ${a.orderNumber} • Delivered`,
          subtitle: `${a.totalDistanceKm} km • Verified handover`,
          amount: a.payoutAmount,
        }));

    return {
      partner: {
        id: String(partner._id),
        partnerCode: partner.partnerCode,
        zone: partner.zone,
        isOnline: partner.isOnline,
        verificationStatus: partner.verificationStatus,
        rating: partner.rating,
        todayDeliveries: computedTodayDeliveries,
        todayEarnings: computedTodayEarnings,
        completedOrders: computedCompletedTrips,
        availableBalance: computedAvailableBalance,
      },
      assignments: mappedAssignments,
      weeklyTrend: [
        { day: 'M', heightPercent: 55, color: '#176B45' },
        { day: 'T', heightPercent: 72, color: '#176B45' },
        { day: 'W', heightPercent: 48, color: '#2E9D63' },
        { day: 'T', heightPercent: 85, color: '#176B45' },
        { day: 'F', heightPercent: 68, color: '#2E9D63' },
        { day: 'S', heightPercent: 92, color: '#FF9F43' },
        { day: 'S', heightPercent: 60, color: '#176B45' },
      ],
      payouts: mappedPayouts,
    };
  },

  async setDutyStatus(partnerId: string, isOnline: boolean) {
    const partner = await DeliveryPartnerModel.findById(partnerId);
    if (!partner) throw new NotFoundError('Partner profile not found');
    if (isOnline && partner.verificationStatus !== 'APPROVED') {
      throw new ForbiddenError(
        'Delivery partner verification must be approved before going online'
      );
    }

    if (!isOnline) {
      const activeAssignmentExists = await DeliveryAssignmentModel.exists({
        partnerId: partner._id,
        status: { $in: ['ACCEPTED', 'PICKED_UP', 'OUT_FOR_DELIVERY'] },
      });
      if (activeAssignmentExists) {
        throw new BadRequestError(
          'You cannot go offline while you have an active delivery. Please complete your current order first.'
        );
      }
    }

    partner.isOnline = isOnline;
    partner.isAvailable = isOnline;
    await partner.save();

    emitSocketEvent(`delivery:${String(partner._id)}`, 'delivery:duty_updated', {
      partnerId: String(partner._id),
      isOnline: partner.isOnline,
    });

    return partner.toObject();
  },

  async updateLocation(params: {
    partnerId: string;
    latitude: number;
    longitude: number;
  }) {
    const partner = await DeliveryPartnerModel.findByIdAndUpdate(
      params.partnerId,
      {
        $set: {
          currentLat: params.latitude,
          currentLng: params.longitude,
          lastLocationAt: new Date(),
        },
      },
      { new: true }
    ).lean();
    if (!partner) throw new NotFoundError('Partner not found');

    const activeAssignments = await DeliveryAssignmentModel.find({
      partnerId: partner._id,
      status: { $in: ['ACCEPTED', 'PICKED_UP', 'OUT_FOR_DELIVERY'] },
    })
      .select('orderId')
      .lean();

    for (const assignment of activeAssignments) {
      emitSocketEvent(`order:${String(assignment.orderId)}`, 'delivery:location_updated', {
        orderId: String(assignment.orderId),
        latitude: params.latitude,
        longitude: params.longitude,
        updatedAt: new Date().toISOString(),
      });
    }

    return partner;
  },

  async submitVerificationDocument(params: {
    partnerId: string;
    documentType: string;
    referenceNumber: string;
    privateAssetKey: string;
  }) {
    return DeliveryPartnerDocumentModel.create({
      partnerId: params.partnerId,
      documentType: params.documentType,
      referenceNumber: params.referenceNumber,
      privateAssetKey: params.privateAssetKey,
      status: 'PENDING',
    });
  },

  async acceptAssignment(params: {
    assignmentId: string;
    partnerId: string;
    actorUserId: string;
  }) {
    const partner = await DeliveryPartnerModel.findById(params.partnerId).lean();
    if (!partner || partner.verificationStatus !== 'APPROVED') {
      throw new ForbiddenError('Verified delivery partner account required');
    }
    if (!partner.isOnline) {
      throw new BadRequestError(
        'You are currently offline. Switch duty status to Online to accept delivery assignments'
      );
    }

    const activeCount = await DeliveryAssignmentModel.countDocuments({
      partnerId: partner._id,
      status: { $in: ['ACCEPTED', 'PICKED_UP', 'OUT_FOR_DELIVERY'] },
    });
    if (activeCount >= partner.maxActiveCapacity) {
      throw new ConflictError('Active delivery capacity limit reached');
    }

    // Atomic claim prevents concurrent partners accepting the same task
    const claimed = await DeliveryAssignmentModel.findOneAndUpdate(
      {
        _id: params.assignmentId,
        status: 'PENDING_ACCEPTANCE',
        $or: [
          { partnerId: partner._id },
          { partnerId: null },
          { partnerId: { $exists: false } },
        ],
      },
      {
        $set: {
          partnerId: partner._id,
          status: 'ACCEPTED',
          tagLabel: 'Heading to Shop',
          acceptedAt: new Date(),
        },
      },
      { new: true }
    );

    if (!claimed) {
      throw new ConflictError(
        'Delivery assignment is no longer available or already claimed by another partner'
      );
    }

    await DeliveryStatusHistoryModel.create({
      assignmentId: claimed._id,
      status: 'ACCEPTED',
      actorUserId: params.actorUserId,
    });

    const updatedShopOrders = await ShopOrderModel.find({
      orderId: claimed.orderId,
      status: { $nin: ['CANCELLED', 'REFUNDED', 'FAILED'] },
    })
      .select('shopId')
      .lean();
    await ShopOrderModel.updateMany(
      { orderId: claimed.orderId, status: { $nin: ['CANCELLED', 'REFUNDED', 'FAILED'] } },
      { $set: { status: 'ASSIGNED_FOR_DELIVERY' } }
    );
    const updatedOrder = await OrderModel.findByIdAndUpdate(
      claimed.orderId,
      { $set: { overallStatus: 'ASSIGNED_FOR_DELIVERY' } },
      { new: true }
    )
      .populate('customerId')
      .lean();

    const assignedPayload = {
      orderId: String(claimed.orderId),
      assignmentId: String(claimed._id),
      partnerId: String(partner._id),
      status: 'ASSIGNED_FOR_DELIVERY',
    };
    emitSocketEvent(`order:${String(claimed.orderId)}`, 'delivery:assigned', assignedPayload);
    emitSocketEvent('admin:operations', 'order:status_updated', assignedPayload);
    if (claimed.buildingId) {
      emitSocketEvent(
        `building:${String(claimed.buildingId)}`,
        'building:delivery_updated',
        assignedPayload
      );
    }
    const cust = updatedOrder?.customerId as unknown as { userId?: unknown } | undefined;
    if (cust?.userId) {
      emitSocketEvent(`user:${String(cust.userId)}`, 'order:status_updated', assignedPayload);
    }
    for (const so of updatedShopOrders) {
      emitSocketEvent(`shop:${String(so.shopId)}`, 'order:status_updated', assignedPayload);
    }

    return claimed.toObject();
  },

  async rejectAssignment(params: {
    assignmentId: string;
    partnerId: string;
    actorUserId: string;
  }) {
    const updated = await DeliveryAssignmentModel.findOneAndUpdate(
      {
        _id: params.assignmentId,
        partnerId: params.partnerId,
        status: 'PENDING_ACCEPTANCE',
      },
      { $unset: { partnerId: '' } },
      { new: true }
    ).lean();

    if (!updated) {
      throw new NotFoundError('Pending assignment for partner not found');
    }

    await DeliveryStatusHistoryModel.create({
      assignmentId: updated._id,
      status: 'REJECTED',
      actorUserId: params.actorUserId,
      note: 'Returned to dispatch pool',
    });

    return updated;
  },

  async startOutForDelivery(params: {
    assignmentId: string;
    partnerId: string;
    actorUserId: string;
  }) {
    const partner = await DeliveryPartnerModel.findById(params.partnerId).lean();
    if (!partner || !partner.isOnline) {
      throw new BadRequestError('You are currently offline. Switch duty status to Online to perform delivery actions');
    }

    const assignment = await DeliveryAssignmentModel.findOne({
      _id: params.assignmentId,
      partnerId: params.partnerId,
    });
    if (!assignment) throw new NotFoundError('Assignment not found');

    if (assignment.status === 'OUT_FOR_DELIVERY') {
      return assignment.toObject();
    }

    const unpicked = await DeliveryPackageModel.exists({
      assignmentId: assignment._id,
      pickupVerified: false,
    });
    if (unpicked) {
      throw new BadRequestError(
        'All package QR codes must be verified at shop pickup before marking out for delivery'
      );
    }

    assignment.status = 'OUT_FOR_DELIVERY';
    assignment.tagLabel = 'Out for Delivery';
    await assignment.save();

    await Promise.all([
      DeliveryStatusHistoryModel.create({
        assignmentId: assignment._id,
        status: 'OUT_FOR_DELIVERY',
        actorUserId: params.actorUserId,
      }),
      ShopOrderModel.updateMany(
        { orderId: assignment.orderId, status: { $nin: ['CANCELLED', 'REFUNDED', 'FAILED'] } },
        { $set: { status: 'OUT_FOR_DELIVERY' } }
      ),
      OrderModel.findByIdAndUpdate(assignment.orderId, {
        $set: { overallStatus: 'OUT_FOR_DELIVERY' },
      }),
      OrderStatusHistoryModel.create({
        orderId: assignment.orderId,
        toStatus: 'OUT_FOR_DELIVERY',
        changedByUserId: params.actorUserId,
      }),
    ]);

    const outPayload = {
      orderId: String(assignment.orderId),
      status: 'OUT_FOR_DELIVERY',
    };
    emitSocketEvent(`order:${String(assignment.orderId)}`, 'order:status_updated', outPayload);
    emitSocketEvent('admin:operations', 'order:status_updated', outPayload);
    if (assignment.buildingId) {
      emitSocketEvent(
        `building:${String(assignment.buildingId)}`,
        'building:delivery_updated',
        outPayload
      );
    }
    const shopOrdersOut = await ShopOrderModel.find({
      orderId: assignment.orderId,
      status: { $nin: ['CANCELLED', 'REFUNDED', 'FAILED'] },
    })
      .select('shopId')
      .lean();
    for (const so of shopOrdersOut) {
      emitSocketEvent(`shop:${String(so.shopId)}`, 'order:status_updated', outPayload);
    }
    const parentOutOrder = await OrderModel.findById(assignment.orderId)
      .populate('customerId')
      .lean();
    const outCust = parentOutOrder?.customerId as unknown as { userId?: unknown } | undefined;
    if (outCust?.userId) {
      emitSocketEvent(`user:${String(outCust.userId)}`, 'order:status_updated', outPayload);
    }

    return assignment.toObject();
  },

  async completeDelivery(params: {
    assignmentId: string;
    partnerId: string;
    actorUserId: string;
    handoverQrToken?: string;
    latitude?: number;
    longitude?: number;
  }) {
    const partnerCheck = await DeliveryPartnerModel.findById(params.partnerId).lean();
    if (!partnerCheck || !partnerCheck.isOnline) {
      throw new BadRequestError('You are currently offline. Switch duty status to Online to perform delivery actions');
    }

    const assignment = await DeliveryAssignmentModel.findOne({
      _id: params.assignmentId,
      partnerId: params.partnerId,
    });
    if (!assignment) throw new NotFoundError('Assignment not found');

    if (assignment.status === 'DELIVERED') {
      return assignment.toObject();
    }

    if (params.handoverQrToken?.trim()) {
      await qrService.verifyScannedQrToken({
        rawToken: params.handoverQrToken.trim(),
        purpose: 'HANDOVER',
        scannerUserId: params.actorUserId,
        scannerRole: 'DELIVERY_PARTNER',
        deliveryPartnerId: params.partnerId,
        latitude: params.latitude,
        longitude: params.longitude,
      });
    }

    const packages = await DeliveryPackageModel.find({
      assignmentId: assignment._id,
    }).lean();

    if (packages.some((pkg) => !pkg.pickupVerified)) {
      throw new BadRequestError(
        'Cannot complete delivery before all pickup QR scans are verified'
      );
    }
    if (packages.some((pkg) => !pkg.handoverVerified)) {
      throw new BadRequestError(
        'Customer handover QR verification is required before completing delivery'
      );
    }

    assignment.status = 'DELIVERED';
    assignment.completedAt = new Date();
    await assignment.save();

    await DeliveryStatusHistoryModel.create({
      assignmentId: assignment._id,
      status: 'DELIVERED',
      actorUserId: params.actorUserId,
      latitude: params.latitude,
      longitude: params.longitude,
      note: 'Verified handover completed',
    });

    await ShopOrderModel.updateMany(
      { orderId: assignment.orderId, status: { $nin: ['CANCELLED', 'REFUNDED', 'FAILED'] } },
      { $set: { status: 'DELIVERED' } }
    );

    const order = await OrderModel.findByIdAndUpdate(
      assignment.orderId,
      { $set: { overallStatus: 'DELIVERED', paymentStatus: 'CAPTURED' } },
      { new: true }
    )
      .populate('customerId')
      .lean();

    // Mark COD payment captured upon confirmed delivery handover while leaving online payments untouched.
    await PaymentModel.updateMany(
      { orderId: assignment.orderId, provider: 'COD', status: 'PENDING' },
      { $set: { status: 'CAPTURED', capturedAt: new Date() } }
    );

    await OrderStatusHistoryModel.create({
      orderId: assignment.orderId,
      toStatus: 'DELIVERED',
      changedByUserId: params.actorUserId,
    });

    // Credit partner earnings ledger
    const partner = await DeliveryPartnerModel.findByIdAndUpdate(
      params.partnerId,
      {
        $inc: {
          todayDeliveries: 1,
          completedTrips: 1,
          todayEarnings: assignment.payoutAmount,
          availableBalance: assignment.payoutAmount,
        },
      },
      { new: true }
    ).lean();

    await DeliveryPayoutModel.create({
      partnerId: params.partnerId,
      assignmentId: assignment._id,
      entryType: 'CREDIT',
      title: `Order ${assignment.orderNumber} • Delivered`,
      subtitle: `${assignment.totalDistanceKm} km • Verified handover`,
      amount: assignment.payoutAmount,
      bankAccountMasked: partner?.bankAccountMasked ?? 'SBI ••7104',
      status: 'PENDING',
    });

    // Release vendor pending settlement into available balance
    const shopOrders = await ShopOrderModel.find({
      orderId: assignment.orderId,
      status: { $nin: ['CANCELLED', 'REFUNDED', 'FAILED'] },
    }).lean();
    for (const shopOrder of shopOrders) {
      const shop = await ShopModel.findById(shopOrder.shopId).lean();
      if (shop) {
        const vendorDoc = await VendorModel.findById(shop.vendorId);
        if (vendorDoc) {
          vendorDoc.pendingSettlement = Math.max(
            0,
            roundRupees(vendorDoc.pendingSettlement - shopOrder.netShopAmount)
          );
          const creditAmount = shopOrder.netShopAmount;
          const dueOffset = Math.min(vendorDoc.balanceDue ?? 0, creditAmount);
          if (dueOffset > 0) {
            vendorDoc.balanceDue = roundRupees((vendorDoc.balanceDue ?? 0) - dueOffset);
          }
          vendorDoc.availableBalance = roundRupees(
            vendorDoc.availableBalance + roundRupees(creditAmount - dueOffset)
          );
          await vendorDoc.save();
        }
        await VendorSettlementModel.updateMany(
          { shopOrderId: shopOrder._id, status: 'PENDING' },
          { $set: { status: 'SETTLED', settledAt: new Date() } }
        );
        emitSocketEvent(`shop:${String(shop._id)}`, 'order:status_updated', {
          orderId: String(assignment.orderId),
          shopOrderId: String(shopOrder._id),
          status: 'DELIVERED',
        });
      }
    }

    const customer = order?.customerId as unknown as { userId?: unknown } | undefined;
    if (customer?.userId) {
      await notificationsService.createAndQueue({
        userId: String(customer.userId),
        title: `Delivered: ${assignment.orderNumber}`,
        body: 'Your groceries have been delivered. Rate your local kirana shop in Orders!',
        category: 'DELIVERED',
      });
      emitSocketEvent(`user:${String(customer.userId)}`, 'order:status_updated', {
        orderId: String(assignment.orderId),
        status: 'DELIVERED',
      });
    }

    const deliveredPayload = {
      orderId: String(assignment.orderId),
      status: 'DELIVERED',
    };
    emitSocketEvent(
      `order:${String(assignment.orderId)}`,
      'order:status_updated',
      deliveredPayload
    );
    emitSocketEvent('admin:operations', 'order:status_updated', deliveredPayload);
    if (assignment.buildingId) {
      emitSocketEvent(
        `building:${String(assignment.buildingId)}`,
        'building:delivery_updated',
        deliveredPayload
      );
    }

    return assignment.toObject();
  },

  async requestPartnerPayout(partnerId: string) {
    const partner = await DeliveryPartnerModel.findOneAndUpdate(
      { _id: partnerId, availableBalance: { $gt: 0 } },
      { $set: { availableBalance: 0 } },
      { new: false }
    ).lean();

    if (!partner || partner.availableBalance <= 0) {
      throw new BadRequestError('No available partner balance to withdraw');
    }

    return DeliveryPayoutModel.create({
      partnerId: partner._id,
      entryType: 'PAYOUT',
      title: `Bank Payout • ${partner.bankAccountMasked}`,
      subtitle: 'Requested • Pending bank transfer',
      amount: -partner.availableBalance,
      bankAccountMasked: partner.bankAccountMasked,
      status: 'PROCESSING',
    });
  },
};
