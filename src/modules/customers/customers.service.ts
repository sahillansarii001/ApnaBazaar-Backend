import {
  type CustomerFacingOrderStatus,
  mapOrderStatusToCustomerLabel,
} from '@/constants/domainRules';
import {
  calculateHaversineKm,
  geocodeAddress,
  lookupIndianPinCode,
  reverseGeocodeCoordinates,
} from '@/integrations/maps/googleMapsAdapter';
import {
  AddressModel,
  BuildingModel,
  CategoryModel,
  CustomerModel,
  DeliveryPackageModel,
  GroupCampaignModel,
  GroupDiscountTierModel,
  GroupParticipantModel,
  InventoryModel,
  OrderItemModel,
  OrderModel,
  ProductModel,
  ProductPackOptionModel,
  ServiceAreaModel,
  ShopModel,
  ShopOrderModel,
  UserModel,
  UserProfileModel,
  WishlistItemModel,
} from '@/models';
import { BadRequestError, NotFoundError } from '@/utils/errors';

function formatCountdownText(deadlineAt: Date): string {
  const remainingMs = Math.max(0, deadlineAt.getTime() - Date.now());
  const totalMinutes = Math.floor(remainingMs / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}h ${String(minutes).padStart(2, '0')}m left`;
}

export const customersService = {
  async getCatalogSnapshot(currentUserId?: string) {
    const [categories, shops, products, campaigns] = await Promise.all([
      CategoryModel.find({ isActive: true }).sort({ displayOrder: 1 }).lean(),
      ShopModel.find({
        approvalStatus: 'APPROVED',
        isSuspended: false,
        deletedAt: { $exists: false },
      })
        .sort({ rating: -1 })
        .lean(),
      ProductModel.find({ isActive: true, deletedAt: { $exists: false } }).lean(),
      GroupCampaignModel.find({ status: { $in: ['ACTIVE', 'TARGET_REACHED'] } })
        .sort({ createdAt: -1 })
        .lean(),
    ]);

    const categoryById = new Map(categories.map((cat) => [String(cat._id), cat]));
    const shopById = new Map(shops.map((shop) => [String(shop._id), shop]));

    const [inventories, packOptions, tiers, participants] = await Promise.all([
      InventoryModel.find({
        productId: { $in: products.map((product) => product._id) },
      }).lean(),
      ProductPackOptionModel.find({
        productId: { $in: products.map((product) => product._id) },
      }).lean(),
      GroupDiscountTierModel.find({
        campaignId: { $in: campaigns.map((campaign) => campaign._id) },
      })
        .sort({ minQuantity: 1 })
        .lean(),
      GroupParticipantModel.find({
        campaignId: { $in: campaigns.map((campaign) => campaign._id) },
      })
        .sort({ joinedAt: 1 })
        .lean(),
    ]);

    const inventoryByProduct = new Map(
      inventories.map((inv) => [String(inv.productId), inv])
    );

    const packsByProduct = new Map<string, typeof packOptions>();
    for (const pack of packOptions) {
      const key = String(pack.productId);
      const list = packsByProduct.get(key) ?? [];
      list.push(pack);
      packsByProduct.set(key, list);
    }

    const tiersByCampaign = new Map<string, typeof tiers>();
    for (const tier of tiers) {
      const key = String(tier.campaignId);
      const list = tiersByCampaign.get(key) ?? [];
      list.push(tier);
      tiersByCampaign.set(key, list);
    }

    const participantsByCampaign = new Map<string, typeof participants>();
    for (const participant of participants) {
      const key = String(participant.campaignId);
      const list = participantsByCampaign.get(key) ?? [];
      list.push(participant);
      participantsByCampaign.set(key, list);
    }

    const mappedGroupDeals = campaigns.map((campaign) => {
      const shop = shopById.get(String(campaign.shopId));
      const campaignTiers = tiersByCampaign.get(String(campaign._id)) ?? [];
      const campaignParticipants =
        participantsByCampaign.get(String(campaign._id)) ?? [];

      const nextHigherTier = campaignTiers.find(
        (tier) => tier.minQuantity > campaign.currentQuantity
      );
      const currentParticipant = currentUserId
        ? campaignParticipants.find(
            (participant) => String(participant.userId) === currentUserId
          )
        : undefined;

      const product = products.find(
        (candidate) => String(candidate._id) === String(campaign.productId)
      );

      return {
        id: String(campaign._id),
        campaignCode: campaign.campaignCode,
        title: campaign.title,
        productId: String(campaign.productId),
        productTitle: product ? `${product.name} (${product.packSizeLabel})` : campaign.title,
        shopId: String(campaign.shopId),
        shopName: shop?.name ?? 'Local Kirana',
        distanceKm: 0.4,
        shopRating: shop?.rating ?? 4.8,
        imageKey: product?.imageKey ?? 'basmatiRice',
        unitLabel: campaign.unitLabel,
        currentQuantity: campaign.currentQuantity,
        targetQuantity: campaign.targetQuantity,
        participantsCount: campaignParticipants.length,
        timeRemainingText: formatCountdownText(campaign.deadlineAt),
        currentPrice: campaign.currentPrice,
        regularPrice: campaign.regularPrice,
        nextTierPrice: nextHigherTier?.pricePerUnit ?? campaign.currentPrice,
        nextTierThresholdText: nextHigherTier
          ? `Next tier: ₹${nextHigherTier.pricePerUnit}/${campaign.unitLabel} at ${nextHigherTier.minQuantity} ${campaign.unitLabel}`
          : 'Maximum tier unlocked',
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
        participants: campaignParticipants.map((participant) => ({
          id: String(participant._id),
          name:
            currentUserId && String(participant.userId) === currentUserId
              ? `${participant.participantName} (You)`
              : participant.isCreator
                ? `${participant.participantName} (Creator)`
                : participant.participantName,
          initials: participant.initials,
          flatLabel: participant.flatLabel,
          joinedAgoText: 'Active',
          quantity: participant.quantity,
          unit: campaign.unitLabel,
          isCreator: participant.isCreator,
          isCurrentUser: Boolean(
            currentUserId && String(participant.userId) === currentUserId
          ),
        })),
        isNearby: true,
        joinedByCurrentUser: Boolean(currentParticipant),
        userCommittedQuantity: currentParticipant?.quantity ?? 0,
        createdByCurrentUser: Boolean(
          currentUserId && String(campaign.creatorUserId) === currentUserId
        ),
      };
    });

    const mappedProducts = products
      .filter((product) => product.sku !== 'vp-oil' && product.sku !== 'prod-sugar')
      .map((product) => {
        const shop = shopById.get(String(product.shopId));
        const category = categoryById.get(String(product.categoryId));
        const inventory = inventoryByProduct.get(String(product._id));
        const linkedDeal = mappedGroupDeals.find(
          (deal) => deal.productId === String(product._id)
        );
        const packs = packsByProduct.get(String(product._id)) ?? [];

        return {
          id: String(product._id),
          name: product.name,
          brand: product.brand,
          categoryId: category?.slug ?? 'rice',
          categoryLabel: category?.name ?? 'Groceries',
          description: product.description,
          packSummary: `${product.packSizeLabel} • ${shop?.name ?? 'Local Kirana'}`,
          shopId: String(product.shopId),
          shopName: shop?.name ?? 'Local Kirana',
          price: product.sellingPrice,
          mrp: product.mrp,
          discountPercent: product.discountPercent,
          unitLabel: product.unitLabel,
          stockCount: inventory?.stockCount ?? 0,
          stockUnit: inventory?.stockUnit ?? product.unitLabel,
          imageKey: product.imageKey,
          linkedDealId: linkedDeal?.id,
          isFeaturedPopular: product.isFeaturedPopular,
          packOptions: packs.map((pack) => ({
            id: String(pack._id),
            label: pack.label,
            weightText: pack.weightText,
            regularPrice: pack.regularPrice,
          })),
          discountTiers: linkedDeal?.tiers ?? [],
          nearbyOffers: [
            {
              shopId: String(product.shopId),
              shopName: shop?.name ?? 'Local Kirana',
              distanceKm: 0.4,
              hasActiveGroupDeal: Boolean(linkedDeal),
              joinedQuantityText: linkedDeal
                ? `Active Group Deal (${linkedDeal.currentQuantity} ${linkedDeal.unitLabel} joined)`
                : undefined,
              unitPrice: linkedDeal?.currentPrice ?? product.sellingPrice,
            },
          ],
        };
      });

    const mappedShops = shops.map((shop) => {
      const dealsCount = campaigns.filter(
        (campaign) => String(campaign.shopId) === String(shop._id)
      ).length;
      return {
        id: String(shop._id),
        name: shop.name,
        distanceKm: 0.4,
        rating: shop.rating,
        deliveryEtaMins: shop.deliveryEtaMins,
        activeGroupDealsCount: dealsCount,
        subtitle: `0.4 km • ${shop.deliveryEtaMins} ${shop.deliveryEtaMins === 1 ? 'min' : 'mins'} • ${dealsCount} ${dealsCount === 1 ? 'Group Deal' : 'Group Deals'}`,
        imageKey: shop.imageKey,
      };
    });

    let mappedOrders: Array<{
      id: string;
      orderNumber: string;
      shopSummary: string;
      itemsSummary: string;
      totalAmount: number;
      savingsAmount: number;
      status: CustomerFacingOrderStatus;
      rawStatus: string;
      paymentMethod: string;
      paymentStatus: string;
      placedAtText: string;
      paymentLabel: string;
      isGroupOrder: boolean;
      packages: Array<{
        id: string;
        packageCode: string;
        pickupVerified: boolean;
        handoverVerified: boolean;
      }>;
    }> = [];

    if (currentUserId) {
      const customer = await CustomerModel.findOne({ userId: currentUserId }).lean();
      if (customer) {
        const orders = await OrderModel.find({ customerId: customer._id })
          .sort({ placedAt: -1 })
          .limit(25)
          .lean();

        const [shopOrders, customerPackages] = await Promise.all([
          ShopOrderModel.find({
            orderId: { $in: orders.map((order) => order._id) },
          }).lean(),
          DeliveryPackageModel.find({
            customerId: customer._id,
          }).lean(),
        ]);

        const orderItems = await OrderItemModel.find({
          shopOrderId: { $in: shopOrders.map((so) => so._id) },
        }).lean();

        mappedOrders = orders.map((order) => {
          const children = shopOrders.filter(
            (so) => String(so.orderId) === String(order._id)
          );
          const shopNames = children
            .map((so) => shopById.get(String(so.shopId))?.name)
            .filter(Boolean);
          const itemsForOrder = orderItems.filter((item) =>
            children.some((so) => String(so._id) === String(item.shopOrderId))
          );
          const orderPackages = customerPackages.filter((pkg) =>
            children.some((so) => String(so._id) === String(pkg.shopOrderId))
          );

          return {
            id: String(order._id),
            orderNumber: order.orderNumber,
            shopSummary: shopNames.join(' + ') || 'Local Kirana',
            itemsSummary:
              itemsForOrder.map((item) => `${item.productName} (${item.quantity})`).join(' + ') ||
              'Grocery Order',
            totalAmount: order.payableTotal,
            savingsAmount: order.groupSavingsAmount,
            status: mapOrderStatusToCustomerLabel(order.overallStatus),
            rawStatus: order.overallStatus,
            paymentMethod: order.paymentMethod,
            paymentStatus: order.paymentStatus,
            placedAtText: order.placedAt.toLocaleDateString('en-IN', {
              day: '2-digit',
              month: 'short',
            }),
            paymentLabel:
              order.paymentStatus === 'REFUNDED'
                ? 'Refunded'
                : order.paymentStatus === 'CAPTURED'
                  ? `Paid (${order.paymentMethod})`
                  : order.paymentMethod === 'COD'
                    ? 'COD'
                    : `Payment Pending (${order.paymentMethod})`,
            isGroupOrder: order.isGroupOrder,
            packages: orderPackages.map((pkg) => ({
              id: String(pkg._id),
              packageCode: pkg.packageCode,
              pickupVerified: pkg.pickupVerified,
              handoverVerified: pkg.handoverVerified,
            })),
          };
        });
      }
    }

    return {
      categories: categories.map((cat) => ({
        id: cat.slug,
        label: cat.name,
        icon: cat.iconName,
      })),
      shops: mappedShops,
      products: mappedProducts,
      groupDeals: mappedGroupDeals,
      orders: mappedOrders,
    };
  },

  async getCustomerProfile(customerId: string, userId: string) {
    const [user, profile, customer, addresses] = await Promise.all([
      UserModel.findById(userId).select('-passwordHash').lean(),
      UserProfileModel.findOne({ userId }).lean(),
      CustomerModel.findById(customerId).lean(),
      AddressModel.find({ customerId, deletedAt: { $exists: false } })
        .sort({ isDefault: -1, createdAt: -1 })
        .lean(),
    ]);
    return { user, profile, customer, addresses };
  },

  async listAddresses(customerId: string) {
    return AddressModel.find({ customerId, deletedAt: { $exists: false } })
      .sort({ isDefault: -1, createdAt: -1 })
      .lean();
  },

  async createAddress(
    customerId: string,
    payload: {
      label?: string;
      name: string;
      phoneNumber: string;
      buildingName: string;
      flatNumber: string;
      street: string;
      area: string;
      city: string;
      state?: string;
      pinCode: string;
      latitude?: number;
      longitude?: number;
      deliveryInstructions?: string;
      isDefault?: boolean;
    }
  ) {
    let latitude = payload.latitude;
    let longitude = payload.longitude;
    if (latitude === undefined || longitude === undefined) {
      const geo = await geocodeAddress(
        `${payload.street}, ${payload.area}, ${payload.city} ${payload.pinCode}`
      );
      latitude = geo.latitude;
      longitude = geo.longitude;
    }

    const building = await BuildingModel.findOne({
      name: { $regex: payload.buildingName.trim(), $options: 'i' },
    }).lean();

    const existingAddressCount = await AddressModel.countDocuments({
      customerId,
      deletedAt: { $exists: false },
    });
    const shouldBeDefault = Boolean(payload.isDefault) || existingAddressCount === 0;

    if (shouldBeDefault) {
      await AddressModel.updateMany({ customerId }, { $set: { isDefault: false } });
    }

    return AddressModel.create({
      customerId,
      buildingId: building?._id,
      label: payload.label ?? 'Home',
      name: payload.name,
      phoneNumber: payload.phoneNumber,
      buildingName: payload.buildingName,
      flatNumber: payload.flatNumber,
      street: payload.street,
      area: payload.area,
      city: payload.city,
      state: payload.state ?? 'Karnataka',
      pinCode: payload.pinCode,
      latitude,
      longitude,
      deliveryInstructions: payload.deliveryInstructions,
      isDefault: shouldBeDefault,
    });
  },

  async updateAddress(
    customerId: string,
    addressId: string,
    updates: Record<string, unknown>
  ) {
    if (updates.isDefault === true) {
      await AddressModel.updateMany({ customerId }, { $set: { isDefault: false } });
    }
    const updated = await AddressModel.findOneAndUpdate(
      { _id: addressId, customerId, deletedAt: { $exists: false } },
      { $set: updates },
      { new: true }
    ).lean();
    if (!updated) throw new NotFoundError('Address not found');
    return updated;
  },

  async deleteAddress(customerId: string, addressId: string) {
    const deleted = await AddressModel.findOneAndUpdate(
      { _id: addressId, customerId },
      { $set: { deletedAt: new Date(), isDefault: false } },
      { new: true }
    ).lean();
    if (!deleted) throw new NotFoundError('Address not found');
    return deleted;
  },

  async setDefaultAddress(customerId: string, addressId: string) {
    const target = await AddressModel.findOne({
      _id: addressId,
      customerId,
      deletedAt: { $exists: false },
    }).lean();
    if (!target) throw new NotFoundError('Address not found');

    await AddressModel.updateMany({ customerId }, { $set: { isDefault: false } });
    return AddressModel.findByIdAndUpdate(
      addressId,
      { $set: { isDefault: true } },
      { new: true }
    ).lean();
  },

  async listWishlist(customerId: string) {
    return WishlistItemModel.find({ customerId })
      .populate('productId')
      .sort({ createdAt: -1 })
      .lean();
  },

  async addToWishlist(customerId: string, productId: string) {
    const product = await ProductModel.findById(productId).lean();
    if (!product) throw new NotFoundError('Product not found');

    return WishlistItemModel.findOneAndUpdate(
      { customerId, productId },
      { $setOnInsert: { customerId, productId } },
      { upsert: true, new: true }
    ).lean();
  },

  async removeFromWishlist(customerId: string, productId: string) {
    await WishlistItemModel.deleteOne({ customerId, productId });
    return { removed: true };
  },

  async checkLocationServiceability(params: {
    latitude?: number;
    longitude?: number;
    pinCode?: string;
    address?: string;
  }) {
    if (params.address) {
      const geocoded = await geocodeAddress(params.address);
      params.latitude = geocoded.latitude;
      params.longitude = geocoded.longitude;
    }

    const areas = await ServiceAreaModel.find({ isActive: true }).lean();
    if (params.pinCode) {
      const matchedPinArea = areas.find((area) =>
        area.pinCodes.includes(params.pinCode!)
      );
      if (matchedPinArea) {
        return { serviceable: true, zone: matchedPinArea.name, city: matchedPinArea.city };
      }
    }

    if (params.latitude !== undefined && params.longitude !== undefined) {
      for (const area of areas) {
        const distanceKm = calculateHaversineKm(
          { latitude: params.latitude, longitude: params.longitude },
          { latitude: area.centerLat, longitude: area.centerLng }
        );
        if (distanceKm <= area.radiusKm) {
          return {
            serviceable: true,
            zone: area.name,
            city: area.city,
            distanceFromCenterKm: distanceKm,
          };
        }
      }
      return { serviceable: false, reason: 'Location is outside active delivery zones' };
    }

    throw new BadRequestError('Provide coordinates, pinCode, or address to verify serviceability');
  },

  reverseGeocode: reverseGeocodeCoordinates,
  geocodeAddress,
  lookupPinCode(pinCode: string) {
    const clean = pinCode.replace(/\D/g, '');
    if (clean.length !== 6) {
      throw new BadRequestError('Enter a valid 6-digit PIN code');
    }
    return lookupIndianPinCode(clean);
  },
};
