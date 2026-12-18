import bcrypt from 'bcryptjs';
import { ROLE_ENUM_TO_CLIENT_SLUG, type RoleType } from '@/constants/domainRules';
import { updateSupabaseUserPassword } from '@/integrations/supabase/supabaseAuthAdapter';
import {
  AuditLogModel,
  BuildingAdminModel,
  BuildingModel,
  CouponModel,
  CustomerModel,
  DeliveryAssignmentModel,
  DeliveryPackageModel,
  DeliveryPartnerDocumentModel,
  DeliveryPartnerModel,
  DeliveryPayoutModel,
  GroupCampaignModel,
  OrderItemModel,
  OrderModel,
  OrderStatusHistoryModel,
  PaymentModel,
  PlatformSettingModel,
  RefundModel,
  ServiceAreaModel,
  ShopDocumentModel,
  ShopModel,
  ShopOrderModel,
  SupportTicketModel,
  UserModel,
  UserProfileModel,
  UserRoleAssignmentModel,
  VendorModel,
  VendorSettlementModel,
} from '@/models';
import { notificationsService } from '@/modules/notifications/notifications.service';
import { recordAuditEvent } from '@/services/auditService';
import { updateAccountProfileDetails } from '@/services/userProfileService';
import { emitSocketEvent } from '@/sockets/socketGateway';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
} from '@/utils/errors';
import { maskPhoneNumber, extractInitials } from '@/utils/phone';

const ROLE_DISPLAY_LABEL: Record<RoleType, string> = {
  CUSTOMER: 'Customer',
  VENDOR: 'Vendor',
  DELIVERY_PARTNER: 'Delivery Partner',
  BUILDING_ADMIN: 'Building Admin',
  SUPER_ADMIN: 'Super Admin',
};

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
      vendors,
      shops,
      shopDocs,
      orders,
      shopOrders,
      deliveryPartners,
      partnerDocs,
      campaigns,
      buildings,
      buildingAdmins,
      allUsers,
      refunds,
      coupons,
      tickets,
      settlements,
      serviceAreas,
      assignments,
    ] = await Promise.all([
      CustomerModel.find().populate('userId').sort({ createdAt: -1 }).lean(),
      VendorModel.find().lean(),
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
      BuildingAdminModel.find().lean(),
      UserModel.find({ deletedAt: { $exists: false } }).sort({ createdAt: -1 }).lean(),
      RefundModel.find().sort({ createdAt: -1 }).limit(30).lean(),
      CouponModel.find().sort({ createdAt: -1 }).lean(),
      SupportTicketModel.find().sort({ createdAt: -1 }).limit(30).lean(),
      VendorSettlementModel.find().sort({ createdAt: -1 }).limit(30).lean(),
      ServiceAreaModel.find().lean(),
      DeliveryAssignmentModel.find().populate({ path: 'partnerId', populate: { path: 'userId' } }).lean(),
    ]);

    const allProfiles = await UserProfileModel.find().lean();
    const profileByUserId = new Map(allProfiles.map((p) => [String(p.userId), p]));

    const customerStatsById = new Map<string, { ordersCount: number; totalSpent: number }>();
    for (const order of orders) {
      if (
        order.overallStatus === 'CANCELLED' ||
        order.overallStatus === 'REFUNDED' ||
        order.overallStatus === 'FAILED'
      ) {
        continue;
      }
      const key = String(order.customerId);
      const current = customerStatsById.get(key) ?? { ordersCount: 0, totalSpent: 0 };
      current.ordersCount += 1;
      current.totalSpent += order.payableTotal;
      customerStatsById.set(key, current);
    }

    const mappedCustomers = customers.map((customer) => {
      const liveStats = customerStatsById.get(String(customer._id));
      const ordersCount = liveStats?.ordersCount ?? customer.ordersCount;
      const totalSpent = liveStats?.totalSpent ?? customer.totalSpent;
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
        ordersCount,
        totalSpentText: `${ordersCount} ${ordersCount === 1 ? 'order' : 'orders'} • ₹${totalSpent.toLocaleString('en-IN')} spent`,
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
          userId?: {
            _id: unknown;
            phone: string;
            email?: string;
            emailVerified?: boolean;
          };
        };
        const docs = shopDocs
          .filter((d) => String(d.shopId) === String(shop._id))
          .map((d) => ({
            id: String(d._id),
            title: d.title,
            referenceNumber: d.referenceNumber,
            icon: d.iconName,
            status: d.status,
            ...(d.reviewNote ? { reviewNote: d.reviewNote } : {}),
          }));
        const createdAtDate = (shop as { createdAt?: Date }).createdAt;
        const formattedSubmitted = createdAtDate
          ? createdAtDate.toLocaleDateString('en-IN', {
              day: '2-digit',
              month: 'short',
              year: 'numeric',
            })
          : '08 Dec 2026';

        return {
          id: String(shop._id),
          vendorId: vendor ? String(vendor._id) : '',
          applicationCode: shop.code,
          shopName: shop.name,
          ownerName: vendor?.ownerName ?? 'Shop Owner',
          ownerPhone: vendor?.userId?.phone ?? '',
          ownerEmail: vendor?.userId?.email ?? '',
          emailVerified: Boolean(vendor?.userId?.emailVerified),
          submittedDate: formattedSubmitted,
          address: shop.addressLine,
          area: shop.area,
          city: shop.city,
          state: shop.state ?? 'Karnataka',
          pinCode: shop.pinCode,
          ...(shop.mapLink ? { mapLink: shop.mapLink } : {}),
          ...(shop.coverUrl ? { coverUrl: shop.coverUrl } : {}),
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

    const recentOrderIds = orders.map((order) => order._id);
    const recentOrderIdSet = new Set(recentOrderIds.map((id) => String(id)));
    const recentShopOrderIds = shopOrders
      .filter((so) => recentOrderIdSet.has(String(so.orderId)))
      .map((so) => so._id);

    const [orderItems, orderPayments, orderPackages, orderHistories] =
      await Promise.all([
        recentShopOrderIds.length > 0
          ? OrderItemModel.find({ shopOrderId: { $in: recentShopOrderIds } }).lean()
          : Promise.resolve([]),
        recentOrderIds.length > 0
          ? PaymentModel.find({ orderId: { $in: recentOrderIds } }).lean()
          : Promise.resolve([]),
        recentShopOrderIds.length > 0
          ? DeliveryPackageModel.find({
              shopOrderId: { $in: recentShopOrderIds },
            }).lean()
          : Promise.resolve([]),
        recentOrderIds.length > 0
          ? OrderStatusHistoryModel.find({ orderId: { $in: recentOrderIds } })
              .sort({ createdAt: 1 })
              .lean()
          : Promise.resolve([]),
      ]);

    const itemsByShopOrderId = new Map<string, typeof orderItems>();
    for (const item of orderItems) {
      const key = String(item.shopOrderId);
      const list = itemsByShopOrderId.get(key) ?? [];
      list.push(item);
      itemsByShopOrderId.set(key, list);
    }

    const packagesByShopOrderId = new Map<string, typeof orderPackages>();
    for (const pkg of orderPackages) {
      const key = String(pkg.shopOrderId);
      const list = packagesByShopOrderId.get(key) ?? [];
      list.push(pkg);
      packagesByShopOrderId.set(key, list);
    }

    const paymentByOrderId = new Map(
      orderPayments.map((payment) => [String(payment.orderId), payment])
    );

    const historyByOrderId = new Map<string, typeof orderHistories>();
    for (const entry of orderHistories) {
      const key = String(entry.orderId);
      const list = historyByOrderId.get(key) ?? [];
      list.push(entry);
      historyByOrderId.set(key, list);
    }

    const mappedOrders = orders.map((order) => {
      const cust = customerById.get(String(order.customerId));
      const custUser = cust?.userId as
        | { _id: unknown; phone?: string; email?: string }
        | undefined;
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
      const partnerEntity = assignment?.partnerId as unknown as
        | {
            partnerCode?: string;
            vehicleType?: string;
            vehicleNumber?: string;
            userId?: { _id: unknown; phone?: string };
          }
        | undefined;
      const partnerUser = partnerEntity?.userId;
      const partnerName = partnerUser
        ? profileByUserId.get(String(partnerUser._id))?.fullName
        : undefined;
      const payment = paymentByOrderId.get(String(order._id));
      const orderTimeline = historyByOrderId.get(String(order._id)) ?? [];

      const detailedShopSplits = children.map((so) => {
        const shop = so.shopId as unknown as { name?: string };
        const splitItems = itemsByShopOrderId.get(String(so._id)) ?? [];
        const splitPackages = packagesByShopOrderId.get(String(so._id)) ?? [];
        return {
          id: String(so._id),
          vendorOrderNumber: so.vendorOrderNumber,
          shopName: shop?.name ?? 'Local Shop',
          status: so.status,
          statusLabel: ORDER_TO_ADMIN_LABEL[so.status] ?? so.status,
          ...(so.rejectionReason ? { rejectionReason: so.rejectionReason } : {}),
          subtotal: so.subtotal,
          discountAmount: so.discountAmount,
          platformCommission: so.platformCommission,
          netShopAmount: so.netShopAmount,
          isGroupDeal: so.isGroupDeal,
          items: splitItems.map((item) => ({
            id: String(item._id),
            productName: item.productName,
            packLabel: item.packLabel,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            mrpUnitPrice: item.mrpUnitPrice,
            lineTotal: item.lineTotal,
            isGroupDeal: item.isGroupDeal,
          })),
          packages: splitPackages.map((pkg) => ({
            id: String(pkg._id),
            packageCode: pkg.packageCode,
            description: pkg.description,
            pickupVerified: pkg.pickupVerified,
            handoverVerified: pkg.handoverVerified,
          })),
        };
      });

      const totalPlatformCommission = detailedShopSplits.reduce(
        (sum, split) => sum + split.platformCommission,
        0
      );
      const totalItemsCount = detailedShopSplits.reduce(
        (sum, split) => sum + split.items.reduce((itemSum, item) => itemSum + item.quantity, 0),
        0
      );

      return {
        id: String(order._id),
        orderNumber: order.orderNumber,
        customerName: custProfile?.fullName ?? 'Customer',
        customerPhone: custUser?.phone ?? '',
        customerEmail: custUser?.email ?? '',
        buildingName: order.buildingName,
        flatLabel: order.flatLabel,
        deliveryAddress: order.deliveryAddressSnapshot,
        shopSummary: `${shopNames.join(' + ') || 'Sharma Grocery'}${
          order.isGroupOrder ? ' • Group Deal' : ''
        }`,
        amount: order.payableTotal,
        subtotal: order.regularSubtotal,
        groupSavings: order.groupSavingsAmount,
        couponDiscount: order.couponDiscountAmount,
        couponCode: order.couponCode ?? undefined,
        deliveryFee: order.deliveryFee,
        platformCommission: totalPlatformCommission,
        itemsCount: totalItemsCount,
        isGroupOrder: order.isGroupOrder,
        paymentLabel:
          order.paymentStatus === 'REFUNDED'
            ? 'Refunded'
            : order.paymentStatus === 'CAPTURED'
              ? `Paid (${order.paymentMethod})`
              : order.paymentMethod,
        paymentMethod: order.paymentMethod,
        paymentStatus: order.paymentStatus,
        ...(payment?.razorpayPaymentId || payment?.razorpayOrderId
          ? { paymentReference: payment.razorpayPaymentId ?? payment.razorpayOrderId }
          : {}),
        status: ORDER_TO_ADMIN_LABEL[order.overallStatus] ?? 'Pending',
        rawStatus: order.overallStatus,
        placedAtLabel: order.placedAt.toLocaleString('en-IN', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        }),
        metaLine: `${order.placedAt.toLocaleTimeString('en-IN', {
          hour: '2-digit',
          minute: '2-digit',
        })}${totalItemsCount > 0 ? ` • ${totalItemsCount} ${totalItemsCount === 1 ? 'item' : 'items'}` : ''}${
          partnerName ? ` • Partner: ${partnerName}` : ''
        }`,
        ...(assignment && partnerName
          ? {
              deliveryPartner: {
                name: partnerName,
                phone: partnerUser?.phone ?? '',
                partnerCode: partnerEntity?.partnerCode ?? '',
                vehicleType: partnerEntity?.vehicleType ?? '',
                vehicleNumber: partnerEntity?.vehicleNumber ?? '',
                assignmentStatus: assignment.status,
                totalDistanceKm: assignment.totalDistanceKm,
                payoutAmount: assignment.payoutAmount,
              },
            }
          : {}),
        shopOrders: detailedShopSplits,
        timeline: orderTimeline.map((entry) => ({
          id: String(entry._id),
          ...(entry.fromStatus ? { fromStatus: entry.fromStatus } : {}),
          toStatus: entry.toStatus,
          note: entry.note ?? '',
          timestampLabel: entry.createdAt
            ? entry.createdAt.toLocaleString('en-IN', {
                day: '2-digit',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
              })
            : '',
        })),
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

    const todayDateString = new Date().toDateString();
    const customerByUserId = new Map<string, (typeof customers)[number]>();
    for (const customer of customers) {
      const custUser = customer.userId as unknown as { _id?: unknown };
      const uid = String(custUser?._id ?? customer.userId ?? '');
      if (uid) customerByUserId.set(uid, customer);
    }

    const vendorByUserId = new Map(vendors.map((v) => [String(v.userId), v]));
    const shopByVendorId = new Map<string, (typeof shops)[number]>();
    for (const shop of shops) {
      const vendObj = shop.vendorId as unknown as { _id?: unknown };
      const vid = String(vendObj?._id ?? shop.vendorId ?? '');
      if (vid) shopByVendorId.set(vid, shop);
    }

    const partnerByUserId = new Map<string, (typeof deliveryPartners)[number]>();
    for (const partner of deliveryPartners) {
      const partUser = partner.userId as unknown as { _id?: unknown };
      const uid = String(partUser?._id ?? partner.userId ?? '');
      if (uid) partnerByUserId.set(uid, partner);
    }

    const buildingById = new Map(buildings.map((b) => [String(b._id), b]));
    const buildingAdminByUserId = new Map(
      buildingAdmins.map((ba) => [String(ba.userId), ba])
    );

    const mappedUsers = allUsers
      .filter((account) => account.primaryRole !== 'SUPER_ADMIN')
      .map((account) => {
      const uid = String(account._id);
      const profile = profileByUserId.get(uid);
      const fullName = profile?.fullName ?? 'Apna Bazaar User';
      const joinedMonth = (account.createdAt ?? new Date()).toLocaleDateString('en-IN', {
        month: 'short',
        year: 'numeric',
      });
      const isNewToday =
        (account.createdAt?.toDateString() ?? '') === todayDateString;

      const customer = customerByUserId.get(uid);
      const vendor = vendorByUserId.get(uid);
      const shop = vendor ? shopByVendorId.get(String(vendor._id)) : undefined;
      const partner = partnerByUserId.get(uid);
      const buildingAdmin = buildingAdminByUserId.get(uid);
      const building = buildingAdmin
        ? buildingById.get(String(buildingAdmin.buildingId))
        : undefined;

      let zone = 'Bengaluru';
      let summaryText = `${ROLE_DISPLAY_LABEL[account.primaryRole]} account`;

      if (account.primaryRole === 'CUSTOMER' && customer) {
        zone = customer.zone;
        const liveStats = customerStatsById.get(String(customer._id));
        const ordersCount = liveStats?.ordersCount ?? customer.ordersCount;
        const totalSpent = liveStats?.totalSpent ?? customer.totalSpent;
        summaryText = `${ordersCount} ${ordersCount === 1 ? 'order' : 'orders'} • ₹${totalSpent.toLocaleString('en-IN')} spent`;
      } else if (account.primaryRole === 'VENDOR') {
        zone = shop?.name ? `${shop.name} • ${shop.area}` : 'Vendor Shop';
        const approval = shop?.approvalStatus ?? vendor?.approvalStatus ?? 'PENDING';
        const liveRevenue = shop
          ? shopSalesTotals.get(String(shop._id))?.revenue ?? vendor?.totalRevenue ?? 0
          : vendor?.totalRevenue ?? 0;
        summaryText = `Shop: ${approval} • ₹${Math.round(liveRevenue).toLocaleString('en-IN')} revenue`;
      } else if (account.primaryRole === 'DELIVERY_PARTNER') {
        zone = partner?.zone ?? 'Delivery Zone';
        const kyc = partner?.verificationStatus ?? 'PENDING';
        summaryText = `KYC: ${kyc} • ${partner?.completedTrips ?? 0} trips`;
      } else if (account.primaryRole === 'BUILDING_ADMIN') {
        zone = building?.societyFullName ?? building?.name ?? 'Residential Society';
        const designation = buildingAdmin?.designation ?? 'Society Admin';
        summaryText = `${designation} • ${building?.approvalStatus ?? 'PENDING'}`;
      } else if (account.primaryRole === 'SUPER_ADMIN') {
        zone = 'Apna बाजार HQ';
        summaryText = 'Platform Administrator';
      }

      const isBlocked =
        account.accountStatus === 'BLOCKED' || account.accountStatus === 'SUSPENDED';

      const fallbackNameTokens = fullName.split(/\s+/).filter(Boolean);
      const firstName = profile?.firstName ?? fallbackNameTokens[0] ?? 'Apna';
      const lastName =
        profile?.lastName ??
        (fallbackNameTokens.length > 1 ? fallbackNameTokens.slice(1).join(' ') : '');

      return {
        id: uid,
        userId: uid,
        role: ROLE_ENUM_TO_CLIENT_SLUG[account.primaryRole],
        roleLabel: ROLE_DISPLAY_LABEL[account.primaryRole],
        initials: profile?.initials ?? extractInitials(fullName),
        firstName,
        lastName,
        fullName,
        phone: account.phone,
        maskedPhone: `${maskPhoneNumber(account.phone)} • Joined ${joinedMonth}`,
        email: account.email ?? '',
        joinedMonth,
        totalSpentText: summaryText,
        summaryText,
        zone,
        ...(account.primaryRole === 'VENDOR' && shop
          ? { shopName: shop.name, shopArea: shop.area }
          : {}),
        ...(account.primaryRole === 'DELIVERY_PARTNER' && partner
          ? {
              partnerCode: partner.partnerCode,
              vehicleType: partner.vehicleType,
              vehicleNumber: partner.vehicleNumber ?? '',
            }
          : {}),
        ...(account.primaryRole === 'BUILDING_ADMIN'
          ? {
              designation: buildingAdmin?.designation ?? 'Society Secretary',
              buildingName: building?.societyFullName ?? building?.name ?? '',
            }
          : {}),
        status: (isBlocked ? 'blocked' : 'active') as 'active' | 'blocked',
        isNewToday,
      };
    });

    return {
      customers: mappedCustomers,
      users: mappedUsers,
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
          vehicleType: partner.vehicleType,
          vehicleNumber: partner.vehicleNumber ?? '',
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
        totalUsersCount: mappedUsers.length,
        customersCount: customers.length,
        vendorsCount: shops.length,
        pendingVendorsCount: shops.filter((s) => s.approvalStatus === 'PENDING').length,
        deliveryPartnersCount: deliveryPartners.length,
        onlinePartnersCount: deliveryPartners.filter((d) => d.isOnline).length,
        activeGroupDealsCount: campaigns.filter((c) => c.status === 'ACTIVE').length,
        openTicketsCount: tickets.filter(
          (t) =>
            t.status === 'OPEN' ||
            t.status === 'IN_PROGRESS' ||
            t.status === 'ESCALATED'
        ).length,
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
      emitSocketEvent(`user:${String(vendor.userId)}`, 'vendor:approved', {
        vendorId: String(vendor._id),
        shopId: String(shop._id),
        approvalStatus: targetStatus,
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

  async updateUserAccountStatus(params: {
    userId: string;
    status: 'active' | 'blocked';
    adminUserId: string;
  }) {
    const targetStatus = params.status === 'blocked' ? 'BLOCKED' : 'ACTIVE';
    const user = await UserModel.findOne({
      _id: params.userId,
      deletedAt: { $exists: false },
    });
    if (!user) throw new NotFoundError('User not found');

    if (user.primaryRole === 'SUPER_ADMIN') {
      throw new ForbiddenError('Super Admin accounts cannot be suspended from user management');
    }

    user.accountStatus = targetStatus;
    await user.save();

    await CustomerModel.findOneAndUpdate(
      { userId: user._id },
      { $set: { status: targetStatus } }
    );

    const vendor = await VendorModel.findOne({ userId: user._id }).lean();
    if (vendor) {
      await ShopModel.updateMany(
        { vendorId: vendor._id },
        {
          $set: {
            isSuspended: params.status === 'blocked',
            ...(params.status === 'blocked' ? { isOpen: false } : {}),
          },
        }
      );
    }

    if (params.status === 'blocked') {
      await DeliveryPartnerModel.updateMany(
        { userId: user._id },
        { $set: { isOnline: false, isAvailable: false } }
      );
    }

    await recordAuditEvent({
      actorUserId: params.adminUserId,
      actorRole: 'SUPER_ADMIN',
      action: `USER_${targetStatus}`,
      resourceType: 'User',
      resourceId: String(user._id),
      details: { role: user.primaryRole },
    });

    return {
      id: String(user._id),
      role: ROLE_ENUM_TO_CLIENT_SLUG[user.primaryRole],
      status: params.status,
    };
  },

  async deleteUserAccount(params: { userId: string; adminUserId: string }) {
    const user = await UserModel.findById(params.userId);
    if (!user) throw new NotFoundError('User account not found');
    if (user.primaryRole === 'SUPER_ADMIN') {
      throw new ForbiddenError('Super Admin accounts cannot be deleted');
    }

    const uid = user._id;
    await Promise.all([
      UserModel.deleteOne({ _id: uid }),
      UserProfileModel.deleteMany({ userId: uid }),
      UserRoleAssignmentModel.deleteMany({ userId: uid }),
      CustomerModel.deleteMany({ userId: uid }),
      VendorModel.deleteMany({ userId: uid }),
      DeliveryPartnerModel.deleteMany({ userId: uid }),
      BuildingAdminModel.deleteMany({ userId: uid }),
    ]);

    await recordAuditEvent({
      actorUserId: params.adminUserId,
      actorRole: 'SUPER_ADMIN',
      action: 'USER_ACCOUNT_DELETED',
      resourceType: 'User',
      resourceId: String(uid),
    });

    return { userId: String(uid), deleted: true };
  },

  async updateUserDetails(params: {
    userId: string;
    adminUserId: string;
    firstName?: string;
    lastName?: string;
    fullName?: string;
    phone?: string;
    email?: string;
    zone?: string;
    shopName?: string;
    designation?: string;
    vehicleType?: string;
    vehicleNumber?: string;
  }) {
    const { userId, adminUserId, ...updates } = params;
    return updateAccountProfileDetails({
      ...updates,
      targetUserId: userId,
      actorUserId: adminUserId,
      actorRole: 'SUPER_ADMIN',
      auditAction: 'USER_DETAILS_UPDATED_BY_ADMIN',
    });
  },

  async resetUserPassword(params: {
    userId: string;
    newPassword: string;
    adminUserId: string;
  }) {
    if (params.newPassword.length < 6) {
      throw new BadRequestError('Password must be at least 6 characters');
    }

    const user = await UserModel.findOne({
      _id: params.userId,
      deletedAt: { $exists: false },
    });
    if (!user) throw new NotFoundError('User not found');

    user.passwordHash = await bcrypt.hash(params.newPassword, 10);
    await user.save();

    if (user.supabaseAuthId) {
      await updateSupabaseUserPassword(user.supabaseAuthId, params.newPassword);
    }

    await recordAuditEvent({
      actorUserId: params.adminUserId,
      actorRole: 'SUPER_ADMIN',
      action: 'USER_PASSWORD_RESET_BY_ADMIN',
      resourceType: 'User',
      resourceId: String(user._id),
      details: { targetRole: user.primaryRole },
    });

    await notificationsService.createAndQueue({
      userId: String(user._id),
      title: 'Account Password Updated',
      body: 'Your Apna बाजार account password was updated by platform administration.',
      category: 'ACCOUNT_SECURITY',
    });

    return {
      userId: String(user._id),
      passwordUpdated: true,
    };
  },

  async bulkReviewVendorApplications(params: {
    vendorIds: string[];
    decision: 'approved' | 'rejected' | 'docs-requested';
    reviewerUserId: string;
  }) {
    const successful: string[] = [];
    const failed: Array<{ id: string; reason: string }> = [];

    for (const vendorId of params.vendorIds) {
      try {
        await this.reviewVendorApplication({
          applicationId: vendorId,
          decision: params.decision,
          adminUserId: params.reviewerUserId,
        });
        successful.push(vendorId);
      } catch (error) {
        failed.push({
          id: vendorId,
          reason: error instanceof Error ? error.message : 'Processing error',
        });
      }
    }

    return { successful, failed, totalProcessed: params.vendorIds.length };
  },

  async bulkProcessPayouts(params: {
    payoutIds: string[];
    reviewerUserId: string;
  }) {
    const successful: string[] = [];
    const failed: Array<{ id: string; reason: string }> = [];

    for (const payoutId of params.payoutIds) {
      try {
        const payout = await DeliveryPayoutModel.findById(payoutId);
        if (!payout) {
          failed.push({ id: payoutId, reason: 'Payout record not found' });
          continue;
        }
        if (payout.status === 'SETTLED') {
          failed.push({ id: payoutId, reason: 'Already settled' });
          continue;
        }
        payout.status = 'SETTLED';
        payout.settledAt = new Date();
        await payout.save();
        successful.push(payoutId);
      } catch (error) {
        failed.push({
          id: payoutId,
          reason: error instanceof Error ? error.message : 'Processing error',
        });
      }
    }

    return { successful, failed, totalProcessed: params.payoutIds.length };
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

    emitSocketEvent(`user:${String(partner.userId)}`, 'delivery:approved', {
      partnerId: String(partner._id),
      verificationStatus: params.decision,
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
