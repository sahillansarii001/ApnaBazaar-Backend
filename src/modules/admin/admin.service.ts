import {
  AuditLogModel,
  BuildingModel,
  CouponModel,
  CustomerModel,
  DeliveryAssignmentModel,
  DeliveryPartnerDocumentModel,
  DeliveryPartnerModel,
  GroupCampaignModel,
  OrderModel,
  PlatformSettingModel,
  RefundModel,
  ServiceAreaModel,
  ShopDocumentModel,
  ShopModel,
  ShopOrderModel,
  SupportTicketModel,
  UserModel,
  UserProfileModel,
  VendorModel,
  VendorSettlementModel,
} from '@/models';
import { notificationsService } from '@/modules/notifications/notifications.service';
import { recordAuditEvent } from '@/services/auditService';
import { NotFoundError } from '@/utils/errors';
import { maskPhoneNumber, extractInitials } from '@/utils/phone';

const APPROVAL_TO_CLIENT: Record<
  string,
  'pending' | 'approved' | 'rejected' | 'docs-requested'
> = {
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
  DOCS_REQUESTED: 'docs-requested',
};

const ORDER_TO_ADMIN_LABEL: Record<
  string,
  'Pending' | 'Preparing' | 'Out for Delivery' | 'Delivered' | 'Cancelled'
> = {
  PENDING_PAYMENT: 'Pending',
  CONFIRMED: 'Pending',
  ACCEPTED: 'Preparing',
  PREPARING: 'Preparing',
  READY_FOR_PICKUP: 'Preparing',
  ASSIGNED_FOR_DELIVERY: 'Preparing',
  PICKED_UP: 'Out for Delivery',
  OUT_FOR_DELIVERY: 'Out for Delivery',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
  REFUND_PENDING: 'Cancelled',
  REFUNDED: 'Cancelled',
  FAILED: 'Cancelled',
};

export const adminService = {
  async getPlatformOverview() {
    const [
      customers,
      shops,
      shopDocs,
      orders,
      shopOrders,
      deliveryPartners,
      partnerDocs,
      campaigns,
      buildings,
      refunds,
      coupons,
      tickets,
      settlements,
      serviceAreas,
      assignments,
    ] = await Promise.all([
      CustomerModel.find().populate('userId').sort({ createdAt: -1 }).lean(),
      ShopModel.find({ deletedAt: { $exists: false } })
        .populate({ path: 'vendorId', populate: { path: 'userId' } })
        .sort({ createdAt: -1 })
        .lean(),
      ShopDocumentModel.find().lean(),
      OrderModel.find().sort({ placedAt: -1 }).limit(50).lean(),
      ShopOrderModel.find().populate('shopId', 'name').lean(),
      DeliveryPartnerModel.find().populate('userId').sort({ createdAt: -1 }).lean(),
      DeliveryPartnerDocumentModel.find().lean(),
      GroupCampaignModel.find().sort({ createdAt: -1 }).lean(),
      BuildingModel.find({ deletedAt: { $exists: false } }).sort({ createdAt: -1 }).lean(),
      RefundModel.find().sort({ createdAt: -1 }).limit(30).lean(),
      CouponModel.find().sort({ createdAt: -1 }).lean(),
      SupportTicketModel.find().sort({ createdAt: -1 }).limit(30).lean(),
      VendorSettlementModel.find().sort({ createdAt: -1 }).limit(30).lean(),
      ServiceAreaModel.find().lean(),
      DeliveryAssignmentModel.find().populate({ path: 'partnerId', populate: { path: 'userId' } }).lean(),
    ]);

    const allProfiles = await UserProfileModel.find().lean();
    const profileByUserId = new Map(allProfiles.map((p) => [String(p.userId), p]));

    const mappedCustomers = customers.map((customer) => {
      const user = customer.userId as unknown as {
        _id: unknown;
        phone: string;
        createdAt: Date;
        accountStatus: string;
      };
      const profile = user ? profileByUserId.get(String(user._id)) : undefined;
      const joinedMonth = (user?.createdAt ?? new Date()).toLocaleDateString('en-IN', {
        month: 'short',
        year: 'numeric',
      });
      const isToday =
        (user?.createdAt?.toDateString() ?? '') === new Date().toDateString();

      return {
        id: String(customer._id),
        userId: user ? String(user._id) : '',
        initials: profile?.initials ?? extractInitials(profile?.fullName ?? 'AB'),
        fullName: profile?.fullName ?? 'Customer',
        maskedPhone: `${maskPhoneNumber(user?.phone ?? '')} • Joined ${joinedMonth}`,
        joinedMonth,
        ordersCount: customer.ordersCount,
        totalSpentText: `${customer.ordersCount} orders • ₹${customer.totalSpent.toLocaleString('en-IN')} spent`,
        zone: customer.zone,
        status: (customer.status === 'BLOCKED' || user?.accountStatus === 'BLOCKED'
          ? 'blocked'
          : 'active') as 'active' | 'blocked',
        isNewToday: isToday,
      };
    });

    const mappedVendorApplications = shops
      .sort((a, b) => (a.approvalStatus === 'PENDING' ? -1 : b.approvalStatus === 'PENDING' ? 1 : 0))
      .map((shop) => {
        const vendor = shop.vendorId as unknown as {
          _id: unknown;
          ownerName: string;
          userId?: { _id: unknown; phone: string };
        };
        const docs = shopDocs
          .filter((d) => String(d.shopId) === String(shop._id))
          .map((d) => ({
            id: String(d._id),
            title: d.title,
            referenceNumber: d.referenceNumber,
            icon: d.iconName,
            status: d.status,
          }));

        return {
          id: String(shop._id),
          vendorId: vendor ? String(vendor._id) : '',
          applicationCode: shop.code,
          shopName: shop.name,
          ownerName: vendor?.ownerName ?? 'Shop Owner',
          submittedDate: '08 Dec 2026',
          address: shop.addressLine,
          maskedPhone: maskPhoneNumber(vendor?.userId?.phone ?? '+919900100000'),
          categories: shop.categoriesSummary,
          imageKey: shop.imageKey,
          status: APPROVAL_TO_CLIENT[shop.approvalStatus] ?? 'pending',
          isSuspended: shop.isSuspended,
          documents: docs,
        };
      });

    const customerById = new Map(customers.map((c) => [String(c._id), c]));
    const assignmentByOrderId = new Map(
      assignments.map((a) => [String(a.orderId), a])
    );

    const mappedOrders = orders.map((order) => {
      const cust = customerById.get(String(order.customerId));
      const custUser = cust?.userId as unknown as { _id: unknown } | undefined;
      const custProfile = custUser ? profileByUserId.get(String(custUser._id)) : undefined;
      const children = shopOrders.filter(
        (so) => String(so.orderId) === String(order._id)
      );
      const shopNames = children
        .map((so) => {
          const shop = so.shopId as unknown as { name?: string };
          return shop?.name;
        })
        .filter(Boolean);
      const assignment = assignmentByOrderId.get(String(order._id));
      const partnerUser = (
        assignment?.partnerId as unknown as { userId?: { _id: unknown } } | undefined
      )?.userId;
      const partnerName = partnerUser
        ? profileByUserId.get(String(partnerUser._id))?.fullName
        : undefined;

      return {
        id: String(order._id),
        orderNumber: order.orderNumber,
        customerName: custProfile?.fullName ?? 'Customer',
        shopSummary: `${shopNames.join(' + ') || 'Sharma Grocery'}${
          order.isGroupOrder ? ' • Group Deal' : ''
        }`,
        amount: order.payableTotal,
        paymentLabel:
          order.paymentStatus === 'REFUNDED'
            ? 'Refunded'
            : order.paymentStatus === 'CAPTURED'
              ? `Paid (${order.paymentMethod})`
              : order.paymentMethod,
        status: ORDER_TO_ADMIN_LABEL[order.overallStatus] ?? 'Pending',
        metaLine: `${order.placedAt.toLocaleTimeString('en-IN', {
          hour: '2-digit',
          minute: '2-digit',
        })}${partnerName ? ` • Partner: ${partnerName}` : ''}`,
      };
    });

    const shopSalesTotals = new Map<string, { name: string; area: string; rating: number; orders: number; revenue: number }>();
    for (const so of shopOrders) {
      const s = so.shopId as unknown as { _id: unknown; name: string };
      const shopFull = shops.find((x) => String(x._id) === String(s._id));
      const key = String(s._id);
      const curr = shopSalesTotals.get(key) ?? {
        name: s.name,
        area: shopFull?.area ?? 'Indiranagar',
        rating: shopFull?.rating ?? 4.8,
        orders: 0,
        revenue: 0,
      };
      curr.orders += 1;
      curr.revenue += so.subtotal;
      shopSalesTotals.set(key, curr);
    }

    const topShops = Array.from(shopSalesTotals.entries())
      .sort((a, b) => b[1].revenue - a[1].revenue)
      .slice(0, 5)
      .map(([id, data], idx) => ({
        id,
        rankTitle: `${idx + 1}. ${data.name}`,
        meta: `${data.area} • ${data.orders} orders • ${data.rating} ★`,
        revenueText: `₹${Math.round(data.revenue).toLocaleString('en-IN')}`,
      }));

    const totalGmv = orders.reduce((sum, order) => sum + order.payableTotal, 0);
    const groupOrdersCount = orders.filter((o) => o.isGroupOrder).length;

    return {
      customers: mappedCustomers,
      vendorApplications: mappedVendorApplications,
      orders: mappedOrders,
      gmvBars: [
        { label: '8AM', heightPercent: 45, color: '#176B45' },
        { label: '10AM', heightPercent: 62, color: '#176B45' },
        { label: '12PM', heightPercent: 78, color: '#2E9D63' },
        { label: '2PM', heightPercent: 58, color: '#176B45' },
        { label: '4PM', heightPercent: 88, color: '#FF9F43' },
        { label: '6PM', heightPercent: 95, color: '#176B45' },
      ],
      topShops,
      deliveryPartners: deliveryPartners.map((partner) => {
        const user = partner.userId as unknown as { _id: unknown; phone: string };
        const profile = user ? profileByUserId.get(String(user._id)) : undefined;
        return {
          id: String(partner._id),
          partnerCode: partner.partnerCode,
          fullName: profile?.fullName ?? 'Delivery Partner',
          phone: maskPhoneNumber(user?.phone ?? ''),
          zone: partner.zone,
          isOnline: partner.isOnline,
          verificationStatus: partner.verificationStatus,
          completedTrips: partner.completedTrips,
          documentsCount: partnerDocs.filter(
            (d) => String(d.partnerId) === String(partner._id)
          ).length,
        };
      }),
      groupCampaigns: campaigns,
      buildings,
      refunds,
      coupons,
      supportTickets: tickets,
      vendorSettlements: settlements,
      serviceAreas,
      platformStats: {
        totalRevenue: totalGmv,
        totalOrders: orders.length,
        customersCount: customers.length,
        vendorsCount: shops.length,
        pendingVendorsCount: shops.filter((s) => s.approvalStatus === 'PENDING').length,
        deliveryPartnersCount: deliveryPartners.length,
        onlinePartnersCount: deliveryPartners.filter((d) => d.isOnline).length,
        activeGroupDealsCount: campaigns.filter((c) => c.status === 'ACTIVE').length,
        openTicketsCount: tickets.filter((t) => t.status === 'OPEN').length,
        pendingRefundsCount: refunds.filter((r) => r.status === 'REQUESTED').length,
        groupSharePercent:
          orders.length > 0
            ? Math.round((groupOrdersCount / orders.length) * 1000) / 10
            : 0,
      },
    };
  },

  async reviewVendorApplication(params: {
    applicationId: string;
    decision: 'approved' | 'rejected' | 'docs-requested';
    adminUserId: string;
    reviewNote?: string;
  }) {
    const statusMap = {
      approved: 'APPROVED',
      rejected: 'REJECTED',
      'docs-requested': 'DOCS_REQUESTED',
    } as const;
    const targetStatus = statusMap[params.decision];

    const shop = await ShopModel.findByIdAndUpdate(
      params.applicationId,
      {
        $set: {
          approvalStatus: targetStatus,
          isOpen: params.decision === 'approved',
        },
      },
      { new: true }
    );
    if (!shop) throw new NotFoundError('Shop application not found');

    const vendor = await VendorModel.findByIdAndUpdate(
      shop.vendorId,
      {
        $set: {
          approvalStatus: targetStatus,
          approvedAt: params.decision === 'approved' ? new Date() : undefined,
          approvedById: params.adminUserId,
        },
      },
      { new: true }
    );

    if (params.decision === 'approved' || params.decision === 'rejected') {
      await ShopDocumentModel.updateMany(
        { shopId: shop._id },
        { $set: { status: targetStatus, reviewNote: params.reviewNote } }
      );
    }

    if (vendor?.userId) {
      await notificationsService.createAndQueue({
        userId: String(vendor.userId),
        title: `Shop Verification: ${targetStatus.replace(/_/g, ' ')}`,
        body:
          params.decision === 'approved'
            ? `${shop.name} is verified! You can now publish products and accept orders.`
            : `${shop.name} verification status updated to ${targetStatus}.`,
        category: 'VENDOR_KYC',
      });
    }

    await recordAuditEvent({
      actorUserId: params.adminUserId,
      actorRole: 'SUPER_ADMIN',
      action: `VENDOR_${targetStatus}`,
      resourceType: 'Shop',
      resourceId: String(shop._id),
      details: { shopName: shop.name, reviewNote: params.reviewNote },
    });

    return shop.toObject();
  },

  async updateCustomerAccountStatus(params: {
    customerId: string;
    status: 'active' | 'blocked';
    adminUserId: string;
  }) {
    const targetStatus = params.status === 'blocked' ? 'BLOCKED' : 'ACTIVE';
    const customer = await CustomerModel.findByIdAndUpdate(
      params.customerId,
      { $set: { status: targetStatus } },
      { new: true }
    );
    if (!customer) throw new NotFoundError('Customer not found');

    await UserModel.findByIdAndUpdate(customer.userId, {
      $set: { accountStatus: targetStatus },
    });

    await recordAuditEvent({
      actorUserId: params.adminUserId,
      actorRole: 'SUPER_ADMIN',
      action: `CUSTOMER_${targetStatus}`,
      resourceType: 'Customer',
      resourceId: String(customer._id),
    });

    return customer.toObject();
  },

  async verifyDeliveryPartner(params: {
    partnerId: string;
    decision: 'APPROVED' | 'REJECTED' | 'DOCS_REQUESTED';
    adminUserId: string;
  }) {
    const partner = await DeliveryPartnerModel.findByIdAndUpdate(
      params.partnerId,
      {
        $set: {
          verificationStatus: params.decision,
          approvedAt: params.decision === 'APPROVED' ? new Date() : undefined,
        },
      },
      { new: true }
    );
    if (!partner) throw new NotFoundError('Delivery partner not found');

    await DeliveryPartnerDocumentModel.updateMany(
      { partnerId: partner._id },
      { $set: { status: params.decision } }
    );

    await notificationsService.createAndQueue({
      userId: String(partner.userId),
      title: `Delivery Partner Verification: ${params.decision}`,
      body:
        params.decision === 'APPROVED'
          ? 'Your documents are verified. You can now go online and accept deliveries.'
          : `Your verification status changed to ${params.decision}.`,
      category: 'DELIVERY_KYC',
    });

    await recordAuditEvent({
      actorUserId: params.adminUserId,
      actorRole: 'SUPER_ADMIN',
      action: `DELIVERY_PARTNER_${params.decision}`,
      resourceType: 'DeliveryPartner',
      resourceId: String(partner._id),
    });

    return partner.toObject();
  },

  async verifyBuilding(params: {
    buildingId: string;
    decision: 'APPROVED' | 'REJECTED';
    adminUserId: string;
  }) {
    const building = await BuildingModel.findByIdAndUpdate(
      params.buildingId,
      { $set: { approvalStatus: params.decision } },
      { new: true }
    );
    if (!building) throw new NotFoundError('Building not found');

    await recordAuditEvent({
      actorUserId: params.adminUserId,
      actorRole: 'SUPER_ADMIN',
      action: `BUILDING_${params.decision}`,
      resourceType: 'Building',
      resourceId: String(building._id),
    });
    return building.toObject();
  },

  async listAuditLogs() {
    return AuditLogModel.find().sort({ createdAt: -1 }).limit(100).lean();
  },

  async upsertSetting(key: string, valueJson: Record<string, unknown>, adminUserId: string) {
    const setting = await PlatformSettingModel.findOneAndUpdate(
      { key },
      { $set: { valueJson, updatedById: adminUserId } },
      { upsert: true, new: true }
    ).lean();
    await recordAuditEvent({
      actorUserId: adminUserId,
      actorRole: 'SUPER_ADMIN',
      action: 'PLATFORM_SETTING_UPDATED',
      resourceType: 'PlatformSetting',
      resourceId: key,
    });
    return setting;
  },
};
