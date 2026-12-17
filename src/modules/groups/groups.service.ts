import crypto from 'node:crypto';
import type {
  CampaignFundingSource,
  ShortfallPolicy,
} from '@/constants/domainRules';
import { scheduleGroupDeadlineJob } from '@/jobs/queueManager';
import {
  GroupCampaignModel,
  GroupDiscountTierModel,
  GroupParticipantModel,
  InventoryModel,
  InventoryMovementModel,
  OrderItemModel,
  OrderModel,
  OrderStatusHistoryModel,
  ProductModel,
  ShopModel,
  ShopOrderModel,
  UserModel,
  UserProfileModel,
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
import { env } from '@/config/env';
import { extractInitials } from '@/utils/phone';
import { renderQrCodeDataUrl } from '@/utils/qrTokens';

export interface TierDefinitionInput {
  rangeLabel: string;
  minQuantity: number;
  maxQuantity?: number;
  pricePerUnit: number;
}

export function resolveTierPriceForQuantity(
  tiers: Array<{ minQuantity: number; pricePerUnit: number }>,
  combinedQuantity: number,
  fallbackRegularPrice: number
): number {
  const sortedTiers = [...tiers].sort((first, second) => second.minQuantity - first.minQuantity);
  const matched = sortedTiers.find((tier) => combinedQuantity >= tier.minQuantity);
  return matched ? matched.pricePerUnit : fallbackRegularPrice;
}

async function reserveInventoryForGroup(params: {
  productId: string;
  deltaQuantity: number;
  campaignId: string;
  actorUserId: string;
}): Promise<void> {
  if (params.deltaQuantity === 0) return;

  if (params.deltaQuantity > 0) {
    const reserved = await InventoryModel.findOneAndUpdate(
      {
        productId: params.productId,
        $expr: {
          $gte: [{ $subtract: ['$stockCount', '$reservedCount'] }, params.deltaQuantity],
        },
      },
      { $inc: { reservedCount: params.deltaQuantity } },
      { new: true }
    ).lean();

    if (!reserved) {
      throw new ConflictError(
        'Insufficient available inventory to reserve requested group quantity'
      );
    }

    await InventoryMovementModel.create({
      inventoryId: reserved._id,
      delta: -params.deltaQuantity,
      balanceAfter: Math.max(0, reserved.stockCount - reserved.reservedCount),
      reason: 'GROUP_RESERVATION',
      referenceId: params.campaignId,
      actorUserId: params.actorUserId,
    });
    return;
  }

  const releaseAmount = Math.abs(params.deltaQuantity);
  const released = await InventoryModel.findOneAndUpdate(
    { productId: params.productId, reservedCount: { $gte: releaseAmount } },
    { $inc: { reservedCount: -releaseAmount } },
    { new: true }
  ).lean();

  if (released) {
    await InventoryMovementModel.create({
      inventoryId: released._id,
      delta: releaseAmount,
      balanceAfter: Math.max(0, released.stockCount - released.reservedCount),
      reason: 'GROUP_RESERVATION_RELEASE',
      referenceId: params.campaignId,
      actorUserId: params.actorUserId,
    });
  }
}

export const groupsService = {
  async serializeCampaign(campaignId: string, currentUserId?: string) {
    const campaign = await GroupCampaignModel.findById(campaignId).lean();
    if (!campaign) throw new NotFoundError('Group campaign not found');

    const [product, shop, tiers, participants] = await Promise.all([
      ProductModel.findById(campaign.productId).lean(),
      ShopModel.findById(campaign.shopId).lean(),
      GroupDiscountTierModel.find({ campaignId: campaign._id })
        .sort({ minQuantity: 1 })
        .lean(),
      GroupParticipantModel.find({ campaignId: campaign._id })
        .sort({ joinedAt: 1 })
        .lean(),
    ]);

    const nextTier = tiers.find((tier) => tier.minQuantity > campaign.currentQuantity);
    const currentParticipant = currentUserId
      ? participants.find((p) => String(p.userId) === currentUserId)
      : undefined;

    const remainingMs = Math.max(0, campaign.deadlineAt.getTime() - Date.now());
    const totalMinutes = Math.floor(remainingMs / 60000);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;

    return {
      id: String(campaign._id),
      campaignCode: campaign.campaignCode,
      inviteToken: campaign.inviteToken,
      status: campaign.status,
      shortfallPolicy: campaign.shortfallPolicy,
      fundingSource: campaign.fundingSource,
      deadlineAt: campaign.deadlineAt.toISOString(),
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
      participantsCount: participants.length,
      timeRemainingText:
        remainingMs === 0
          ? 'Expired'
          : `${String(hours).padStart(2, '0')}h ${String(minutes).padStart(2, '0')}m left`,
      currentPrice: campaign.currentPrice,
      regularPrice: campaign.regularPrice,
      nextTierPrice: nextTier?.pricePerUnit ?? campaign.currentPrice,
      nextTierThresholdText: nextTier
        ? `Next tier: ₹${nextTier.pricePerUnit}/${campaign.unitLabel} at ${nextTier.minQuantity} ${campaign.unitLabel}`
        : 'Maximum tier unlocked',
      creatorName: campaign.creatorName,
      creatorInitials: campaign.creatorInitials,
      creatorBuilding: campaign.buildingName,
      tiers: tiers.map((tier) => ({
        id: String(tier._id),
        rangeLabel: tier.rangeLabel,
        minQuantity: tier.minQuantity,
        maxQuantity: tier.maxQuantity,
        pricePerUnit: tier.pricePerUnit,
      })),
      participants: participants.map((participant) => ({
        id: String(participant._id),
        name:
          currentUserId && String(participant.userId) === currentUserId
            ? `${participant.participantName} (You)`
            : participant.isCreator
              ? `${participant.participantName} (Creator)`
              : participant.participantName,
        initials: participant.initials,
        flatLabel: participant.flatLabel,
        joinedAgoText: 'Joined',
        quantity: participant.quantity,
        unit: campaign.unitLabel,
        isCreator: participant.isCreator,
        isCurrentUser: Boolean(
          currentUserId && String(participant.userId) === currentUserId
        ),
        regularConsentAccepted: participant.regularConsentAccepted,
      })),
      isNearby: true,
      joinedByCurrentUser: Boolean(currentParticipant),
      userCommittedQuantity: currentParticipant?.quantity ?? 0,
      createdByCurrentUser: Boolean(
        currentUserId && String(campaign.creatorUserId) === currentUserId
      ),
    };
  },

  async listCampaigns(params: {
    status?: string;
    shopId?: string;
    currentUserId?: string;
  }) {
    const filter: Record<string, unknown> = {};
    if (params.status) {
      filter.status = params.status;
    } else {
      filter.status = { $in: ['ACTIVE', 'TARGET_REACHED'] };
    }
    if (params.shopId) filter.shopId = params.shopId;

    const campaigns = await GroupCampaignModel.find(filter)
      .sort({ createdAt: -1 })
      .lean();
    return Promise.all(
      campaigns.map((campaign) =>
        this.serializeCampaign(String(campaign._id), params.currentUserId)
      )
    );
  },

  async createCampaign(params: {
    creatorUserId: string;
    productId: string;
    shopId?: string;
    targetQuantity: number;
    initialQuantity: number;
    buildingName: string;
    deadlineHours?: number;
    deadlineAt?: Date;
    fundingSource?: CampaignFundingSource;
    shortfallPolicy?: ShortfallPolicy;
    tiers?: TierDefinitionInput[];
    flatLabel?: string;
  }) {
    const product = await ProductModel.findById(params.productId).lean();
    if (!product || !product.isActive) {
      throw new NotFoundError('Eligible product not found');
    }

    const targetShopId = params.shopId ?? String(product.shopId);
    if (String(product.shopId) !== targetShopId) {
      throw new BadRequestError(
        'Group campaigns must pair the product with its owning eligible shop'
      );
    }

    const shop = await ShopModel.findById(targetShopId).lean();
    if (!shop || shop.approvalStatus !== 'APPROVED' || shop.isSuspended) {
      throw new ForbiddenError('Selected shop is not approved for group campaigns');
    }

    const [creatorProfile, creatorUser] = await Promise.all([
      UserProfileModel.findOne({ userId: params.creatorUserId }).lean(),
      UserModel.findById(params.creatorUserId).lean(),
    ]);
    if (!creatorUser) throw new NotFoundError('Creator user not found');

    const resolvedTiers: TierDefinitionInput[] =
      params.tiers && params.tiers.length > 0
        ? params.tiers
        : [
            {
              rangeLabel: `1–${Math.max(9, Math.floor(params.targetQuantity * 0.19))} ${product.unitLabel}`,
              minQuantity: 1,
              maxQuantity: Math.max(9, Math.floor(params.targetQuantity * 0.19)),
              pricePerUnit: product.mrp,
            },
            {
              rangeLabel: `${Math.floor(params.targetQuantity * 0.2)}–${Math.floor(params.targetQuantity * 0.49)} ${product.unitLabel}`,
              minQuantity: Math.max(10, Math.floor(params.targetQuantity * 0.2)),
              maxQuantity: Math.floor(params.targetQuantity * 0.49),
              pricePerUnit: roundRupees(product.sellingPrice),
            },
            {
              rangeLabel: `${Math.floor(params.targetQuantity * 0.5)}–${params.targetQuantity - 1} ${product.unitLabel}`,
              minQuantity: Math.max(20, Math.floor(params.targetQuantity * 0.5)),
              maxQuantity: params.targetQuantity - 1,
              pricePerUnit: roundRupees(product.sellingPrice * 0.9),
            },
            {
              rangeLabel: `${params.targetQuantity}+ ${product.unitLabel}`,
              minQuantity: params.targetQuantity,
              pricePerUnit: roundRupees(product.sellingPrice * 0.8),
            },
          ];

    const startingPrice = resolveTierPriceForQuantity(
      resolvedTiers,
      params.initialQuantity,
      product.mrp
    );

    const deadlineAt =
      params.deadlineAt ??
      new Date(Date.now() + (params.deadlineHours ?? 6) * 3600 * 1000);
    if (deadlineAt.getTime() <= Date.now()) {
      throw new BadRequestError('Campaign deadline must be in the future');
    }

    const campaignCode = `#GRP-${Math.floor(4100 + Math.random() * 5800)}`;
    const inviteToken = `grp-${crypto.randomBytes(6).toString('hex')}`;
    const creatorName = creatorProfile?.fullName ?? 'Apna Bazaar Buyer';

    const campaign = await GroupCampaignModel.create({
      campaignCode,
      inviteToken,
      title: `${product.name} (${product.packSizeLabel})`,
      productId: product._id,
      shopId: shop._id,
      buildingName: params.buildingName,
      creatorUserId: params.creatorUserId,
      creatorName,
      creatorInitials: extractInitials(creatorName),
      targetQuantity: params.targetQuantity,
      currentQuantity: params.initialQuantity,
      unitLabel: product.unitLabel,
      regularPrice: product.mrp,
      currentPrice: startingPrice,
      fundingSource: params.fundingSource ?? 'VENDOR',
      shortfallPolicy: params.shortfallPolicy ?? 'CANCEL_AND_REFUND',
      deadlineAt,
      status:
        params.initialQuantity >= params.targetQuantity ? 'TARGET_REACHED' : 'ACTIVE',
    });

    try {
      await reserveInventoryForGroup({
        productId: String(product._id),
        deltaQuantity: params.initialQuantity,
        campaignId: String(campaign._id),
        actorUserId: params.creatorUserId,
      });
    } catch (error) {
      await GroupCampaignModel.findByIdAndDelete(campaign._id);
      throw error;
    }

    await GroupDiscountTierModel.insertMany(
      resolvedTiers.map((tier, index) => ({
        ...tier,
        campaignId: campaign._id,
        sortOrder: index + 1,
      }))
    );

    await GroupParticipantModel.create({
      campaignId: campaign._id,
      userId: params.creatorUserId,
      participantName: creatorName,
      initials: extractInitials(creatorName),
      flatLabel: params.flatLabel ?? 'Flat 402',
      quantity: params.initialQuantity,
      unitPriceAtLock: startingPrice,
      isCreator: true,
    });

    await scheduleGroupDeadlineJob(
      String(campaign._id),
      deadlineAt.getTime() - Date.now()
    );

    return this.serializeCampaign(String(campaign._id), params.creatorUserId);
  },

  async joinOrUpdateContribution(params: {
    campaignId: string;
    userId: string;
    quantity: number;
    flatLabel?: string;
    replaceExisting?: boolean;
  }) {
    if (!Number.isInteger(params.quantity) || params.quantity <= 0) {
      throw new BadRequestError('Quantity must be a positive integer');
    }

    const campaign = await GroupCampaignModel.findById(params.campaignId);
    if (!campaign) throw new NotFoundError('Group campaign not found');

    if (campaign.deadlineAt.getTime() <= Date.now()) {
      await this.processCampaignDeadline(String(campaign._id));
      throw new BadRequestError('Group campaign deadline has expired');
    }

    if (campaign.status !== 'ACTIVE' && campaign.status !== 'TARGET_REACHED') {
      throw new BadRequestError(
        `Cannot join campaign in status ${campaign.status}`
      );
    }

    const [profile, tiers, existingParticipant] = await Promise.all([
      UserProfileModel.findOne({ userId: params.userId }).lean(),
      GroupDiscountTierModel.find({ campaignId: campaign._id })
        .sort({ minQuantity: 1 })
        .lean(),
      GroupParticipantModel.findOne({
        campaignId: campaign._id,
        userId: params.userId,
      }),
    ]);

    const deltaQuantity = existingParticipant
      ? params.replaceExisting
        ? params.quantity - existingParticipant.quantity
        : params.quantity
      : params.quantity;

    await reserveInventoryForGroup({
      productId: String(campaign.productId),
      deltaQuantity,
      campaignId: String(campaign._id),
      actorUserId: params.userId,
    });

    const participantName = profile?.fullName ?? 'Resident Buyer';
    const nextCombinedQuantity = campaign.currentQuantity + deltaQuantity;
    const previousPrice = campaign.currentPrice;
    const unlockedPrice = resolveTierPriceForQuantity(
      tiers,
      nextCombinedQuantity,
      campaign.regularPrice
    );

    if (existingParticipant) {
      existingParticipant.quantity = existingParticipant.quantity + deltaQuantity;
      existingParticipant.unitPriceAtLock = unlockedPrice;
      if (params.flatLabel) existingParticipant.flatLabel = params.flatLabel;
      await existingParticipant.save();
    } else {
      await GroupParticipantModel.create({
        campaignId: campaign._id,
        userId: params.userId,
        participantName,
        initials: extractInitials(participantName),
        flatLabel: params.flatLabel ?? 'Flat 402',
        quantity: params.quantity,
        unitPriceAtLock: unlockedPrice,
        isCreator: false,
      });
    }

    campaign.currentQuantity = nextCombinedQuantity;
    campaign.currentPrice = unlockedPrice;
    if (nextCombinedQuantity >= campaign.targetQuantity) {
      campaign.status = 'TARGET_REACHED';
    }
    await campaign.save();

    await GroupParticipantModel.updateMany(
      { campaignId: campaign._id },
      { $set: { unitPriceAtLock: unlockedPrice } }
    );

    const payload = {
      campaignId: String(campaign._id),
      currentQuantity: campaign.currentQuantity,
      targetQuantity: campaign.targetQuantity,
      currentPrice: campaign.currentPrice,
      previousPrice,
      participantName,
      status: campaign.status,
    };

    emitSocketEvent(`group:${String(campaign._id)}`, 'group:quantity_updated', payload);
    if (!existingParticipant) {
      emitSocketEvent(`group:${String(campaign._id)}`, 'group:participant_joined', payload);
    }
    if (unlockedPrice < previousPrice) {
      emitSocketEvent(`group:${String(campaign._id)}`, 'group:tier_unlocked', payload);
      const participants = await GroupParticipantModel.find({
        campaignId: campaign._id,
      }).lean();
      for (const participant of participants) {
        await notificationsService.createAndQueue({
          userId: String(participant.userId),
          title: `Group Discount Unlocked: ${campaign.title}`,
          body: `Price dropped to ₹${unlockedPrice}/${campaign.unitLabel} with ${campaign.currentQuantity} ${campaign.unitLabel} combined!`,
          category: 'DISCOUNT_UPDATE',
        });
      }
    }

    return this.serializeCampaign(String(campaign._id), params.userId);
  },

  async leaveGroupCampaign(campaignId: string, userId: string) {
    const campaign = await GroupCampaignModel.findById(campaignId);
    if (!campaign) throw new NotFoundError('Group campaign not found');
    if (campaign.status !== 'ACTIVE' && campaign.status !== 'TARGET_REACHED') {
      throw new BadRequestError('Cannot leave a finalized or cancelled campaign');
    }

    const participant = await GroupParticipantModel.findOne({
      campaignId,
      userId,
    });
    if (!participant) {
      throw new NotFoundError('Participation record not found');
    }
    if (participant.isCreator) {
      throw new BadRequestError(
        'Campaign creator must cancel the campaign instead of leaving'
      );
    }

    const releaseQty = participant.quantity;
    await GroupParticipantModel.deleteOne({ _id: participant._id });
    await reserveInventoryForGroup({
      productId: String(campaign.productId),
      deltaQuantity: -releaseQty,
      campaignId: String(campaign._id),
      actorUserId: userId,
    });

    const tiers = await GroupDiscountTierModel.find({ campaignId: campaign._id })
      .sort({ minQuantity: 1 })
      .lean();
    const nextQty = Math.max(0, campaign.currentQuantity - releaseQty);
    const nextPrice = resolveTierPriceForQuantity(tiers, nextQty, campaign.regularPrice);

    campaign.currentQuantity = nextQty;
    campaign.currentPrice = nextPrice;
    campaign.status = nextQty >= campaign.targetQuantity ? 'TARGET_REACHED' : 'ACTIVE';
    await campaign.save();

    await GroupParticipantModel.updateMany(
      { campaignId: campaign._id },
      { $set: { unitPriceAtLock: nextPrice } }
    );

    return this.serializeCampaign(String(campaign._id), userId);
  },

  async getShareInvitation(campaignId: string) {
    const campaign = await GroupCampaignModel.findById(campaignId).lean();
    if (!campaign) throw new NotFoundError('Group campaign not found');

    const shareUrl = `apnabazaar://group-deals/${String(campaign._id)}?invite=${campaign.inviteToken}`;
    const qrDataUrl = await renderQrCodeDataUrl(shareUrl);

    return {
      campaignId: String(campaign._id),
      campaignCode: campaign.campaignCode,
      inviteToken: campaign.inviteToken,
      shareUrl,
      qrDataUrl,
    };
  },

  async acceptRegularPriceConsent(campaignId: string, userId: string) {
    const updated = await GroupParticipantModel.findOneAndUpdate(
      { campaignId, userId },
      { $set: { regularConsentAccepted: true } },
      { new: true }
    ).lean();
    if (!updated) throw new NotFoundError('Participant record not found');
    return updated;
  },

  async completeCampaign(campaignId: string, actorUserId: string) {
    const campaign = await GroupCampaignModel.findById(campaignId);
    if (!campaign) throw new NotFoundError('Group campaign not found');

    if (campaign.status === 'COMPLETED' || campaign.status === 'CANCELLED') {
      throw new BadRequestError(`Campaign already ${campaign.status.toLowerCase()}`);
    }

    const [product, shop, tiers, participants] = await Promise.all([
      ProductModel.findById(campaign.productId).lean(),
      ShopModel.findById(campaign.shopId).lean(),
      GroupDiscountTierModel.find({ campaignId: campaign._id })
        .sort({ minQuantity: 1 })
        .lean(),
      GroupParticipantModel.find({ campaignId: campaign._id }).lean(),
    ]);
    if (!product || !shop) throw new NotFoundError('Campaign product or shop missing');

    const targetAchieved = campaign.currentQuantity >= campaign.targetQuantity;
    if (!targetAchieved && campaign.shortfallPolicy === 'CANCEL_AND_REFUND') {
      const cancelled = await this.cancelCampaign(campaignId, actorUserId, 'SHORTFALL_CANCELLED');
      return { campaign: cancelled, generatedOrderIds: [] };
    }

    const finalTierPrice = targetAchieved
      ? resolveTierPriceForQuantity(
          tiers,
          campaign.currentQuantity,
          campaign.regularPrice
        )
      : campaign.currentPrice;

    const generatedOrders: string[] = [];

    for (const participant of participants) {
      const unitPrice = targetAchieved
        ? finalTierPrice
        : participant.regularConsentAccepted
          ? campaign.regularPrice
          : null;

      // Never silently charge regular price if participant did not consent
      if (unitPrice === null) {
        await reserveInventoryForGroup({
          productId: String(campaign.productId),
          deltaQuantity: -participant.quantity,
          campaignId: String(campaign._id),
          actorUserId,
        });
        continue;
      }

      const regularSubtotal = roundRupees(campaign.regularPrice * participant.quantity);
      const discountedSubtotal = roundRupees(unitPrice * participant.quantity);
      const savings = roundRupees(Math.max(0, regularSubtotal - discountedSubtotal));
      const { platformCommission, netAmount } = calculateCommissionSplit(
        discountedSubtotal,
        env.PLATFORM_COMMISSION_RATE
      );

      // Deduct actual stock and release reserved stock
      await InventoryModel.findOneAndUpdate(
        { productId: campaign.productId },
        {
          $inc: {
            stockCount: -participant.quantity,
            reservedCount: -Math.min(participant.quantity, 999999),
          },
        }
      );

      const participantCustomer = await UserModel.findById(participant.userId).lean();
      if (!participantCustomer) continue;

      const customerDoc = await (
        await import('@/models')
      ).CustomerModel.findOne({ userId: participant.userId }).lean();
      if (!customerDoc) continue;

      const orderNumber = `#AB-${Math.floor(8600 + Math.random() * 1300)}`;
      const order = await OrderModel.create({
        orderNumber,
        customerId: customerDoc._id,
        buildingName: campaign.buildingName,
        flatLabel: participant.flatLabel,
        deliveryAddressSnapshot: `${participant.flatLabel}, ${campaign.buildingName}`,
        regularSubtotal,
        groupSavingsAmount: savings,
        deliveryFee: env.DEFAULT_BUILDING_DELIVERY_FEE,
        payableTotal: roundRupees(discountedSubtotal + env.DEFAULT_BUILDING_DELIVERY_FEE),
        paymentMethod: 'UPI',
        paymentStatus: 'PENDING',
        overallStatus: 'CONFIRMED',
        isGroupOrder: true,
      });

      const shopOrder = await ShopOrderModel.create({
        orderId: order._id,
        shopId: shop._id,
        vendorOrderNumber: `${orderNumber}-S1`,
        subtotal: discountedSubtotal,
        discountAmount: savings,
        platformCommission,
        netShopAmount: netAmount,
        status: 'CONFIRMED',
        isGroupDeal: true,
      });

      await OrderItemModel.create({
        shopOrderId: shopOrder._id,
        productId: product._id,
        productName: product.name,
        packLabel: `${participant.quantity} ${campaign.unitLabel} × ₹${unitPrice}`,
        quantity: participant.quantity,
        unitPrice,
        mrpUnitPrice: campaign.regularPrice,
        lineTotal: discountedSubtotal,
        isGroupDeal: true,
        groupCampaignId: campaign._id,
      });

      await OrderStatusHistoryModel.create({
        orderId: order._id,
        shopOrderId: shopOrder._id,
        toStatus: 'CONFIRMED',
        changedByUserId: actorUserId,
        note: `Generated from completed group campaign ${campaign.campaignCode}`,
      });

      await GroupParticipantModel.findByIdAndUpdate(participant._id, {
        $set: { shopOrderId: shopOrder._id, unitPriceAtLock: unitPrice },
      });

      generatedOrders.push(String(order._id));

      await notificationsService.createAndQueue({
        userId: String(participant.userId),
        title: `Group Order Finalized: ${campaign.campaignCode}`,
        body: `Your individual order ${orderNumber} (${participant.quantity} ${campaign.unitLabel} @ ₹${unitPrice}) is confirmed.`,
        category: 'GROUP_DEAL',
      });
    }

    campaign.status = 'COMPLETED';
    campaign.currentPrice = finalTierPrice;
    campaign.completedAt = new Date();
    await campaign.save();

    emitSocketEvent(`group:${String(campaign._id)}`, 'group:completed', {
      campaignId: String(campaign._id),
      finalPrice: finalTierPrice,
      generatedOrdersCount: generatedOrders.length,
    });

    return {
      campaign: await this.serializeCampaign(String(campaign._id), actorUserId),
      generatedOrderIds: generatedOrders,
    };
  },

  async cancelCampaign(
    campaignId: string,
    actorUserId: string,
    reason = 'CANCELLED_BY_OWNER'
  ) {
    const campaign = await GroupCampaignModel.findById(campaignId);
    if (!campaign) throw new NotFoundError('Group campaign not found');

    const shop = await ShopModel.findById(campaign.shopId).lean();
    const isCreator = String(campaign.creatorUserId) === actorUserId;
    const isOwningShopVendor = shop && String(shop.vendorId) === actorUserId;

    if (!isCreator && !isOwningShopVendor) {
      const user = await UserModel.findById(actorUserId).lean();
      if (user?.primaryRole !== 'SUPER_ADMIN') {
        throw new ForbiddenError('Not authorized to cancel this campaign');
      }
    }

    const participants = await GroupParticipantModel.find({
      campaignId: campaign._id,
    }).lean();

    await reserveInventoryForGroup({
      productId: String(campaign.productId),
      deltaQuantity: -campaign.currentQuantity,
      campaignId: String(campaign._id),
      actorUserId,
    });

    campaign.status =
      reason === 'SHORTFALL_CANCELLED' ? 'EXPIRED_SHORTFALL' : 'CANCELLED';
    campaign.completedAt = new Date();
    await campaign.save();

    for (const participant of participants) {
      await notificationsService.createAndQueue({
        userId: String(participant.userId),
        title: `Group Deal Cancelled: ${campaign.campaignCode}`,
        body:
          reason === 'SHORTFALL_CANCELLED'
            ? 'Target quantity was not reached before the deadline. Any reserved amount is released.'
            : 'The group campaign was cancelled by the organizer.',
        category: 'GROUP_DEAL',
      });
    }

    return this.serializeCampaign(String(campaign._id), actorUserId);
  },

  async processCampaignDeadline(campaignId: string): Promise<void> {
    const campaign = await GroupCampaignModel.findById(campaignId).lean();
    if (!campaign) return;
    if (campaign.status !== 'ACTIVE' && campaign.status !== 'TARGET_REACHED') return;
    if (campaign.deadlineAt.getTime() > Date.now()) return;

    if (campaign.currentQuantity >= campaign.targetQuantity) {
      await this.completeCampaign(campaignId, String(campaign.creatorUserId));
    } else if (campaign.shortfallPolicy === 'CANCEL_AND_REFUND') {
      await this.cancelCampaign(
        campaignId,
        String(campaign.creatorUserId),
        'SHORTFALL_CANCELLED'
      );
    } else {
      await GroupCampaignModel.findByIdAndUpdate(campaignId, {
        $set: { status: 'EXPIRED_SHORTFALL' },
      });
    }
  },

  async sweepExpiredCampaigns(): Promise<void> {
    const expiredCampaigns = await GroupCampaignModel.find({
      status: { $in: ['ACTIVE', 'TARGET_REACHED'] },
      deadlineAt: { $lte: new Date() },
    })
      .select('_id')
      .lean();

    for (const campaign of expiredCampaigns) {
      await this.processCampaignDeadline(String(campaign._id));
    }
  },

  async placeConsolidatedGroupOrder(campaignId: string, adminUserId: string) {
    const campaign = await GroupCampaignModel.findById(campaignId);
    if (!campaign) throw new NotFoundError('Group campaign not found');

    const participants = await GroupParticipantModel.find({
      campaignId: campaign._id,
    }).lean();

    if (participants.length === 0) {
      throw new BadRequestError('Cannot place a group order without participating residents');
    }

    const result = await this.completeCampaign(campaignId, adminUserId);
    const generatedOrderIds = 'generatedOrderIds' in result ? result.generatedOrderIds : [];

    emitSocketEvent(`building:${String(campaign.buildingId)}`, 'group_deal:order_placed', {
      campaignId: String(campaign._id),
      buildingName: campaign.buildingName,
      totalQuantity: campaign.currentQuantity,
      orderCount: generatedOrderIds.length,
    });

    return {
      success: true,
      campaignId: String(campaign._id),
      totalQuantity: campaign.currentQuantity,
      totalParticipants: participants.length,
      generatedOrderIds,
    };
  },
};
