import type { QRPurpose, RoleType } from '@/constants/domainRules';
import {
  type DeliveryAssignmentDocument,
  DeliveryAssignmentModel,
  type DeliveryPackageDocument,
  DeliveryPackageModel,
  DeliveryStatusHistoryModel,
  OrderModel,
  OrderStatusHistoryModel,
  QRScanHistoryModel,
  type QRTokenDocument,
  QRTokenModel,
  ShopModel,
  ShopOrderModel,
} from '@/models';
import { notificationsService } from '@/modules/notifications/notifications.service';
import { emitSocketEvent } from '@/sockets/socketGateway';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '@/utils/errors';
import {
  hashQrToken,
  issueSignedQrToken,
  renderQrCodeDataUrl,
  verifySignedQrStructure,
} from '@/utils/qrTokens';

export const qrService = {
  async issueFreshPackageToken(params: {
    packageId: string;
    purpose: 'PICKUP' | 'HANDOVER';
    actorUserId: string;
    actorRole: RoleType;
    customerId?: string;
    vendorId?: string;
    deliveryPartnerId?: string;
  }) {
    const pkg = await DeliveryPackageModel.findById(params.packageId).lean();
    if (!pkg) throw new NotFoundError('Delivery package not found');

    const assignment = await DeliveryAssignmentModel.findById(pkg.assignmentId).lean();
    if (!assignment) throw new NotFoundError('Delivery assignment not found');

    if (params.actorRole === 'CUSTOMER') {
      if (String(pkg.customerId) !== params.customerId || params.purpose !== 'HANDOVER') {
        throw new ForbiddenError('Customers can only display their own handover QR token');
      }
    } else if (params.actorRole === 'VENDOR') {
      const shop = await ShopModel.findById(pkg.shopId).lean();
      if (!shop || String(shop.vendorId) !== params.vendorId || params.purpose !== 'PICKUP') {
        throw new ForbiddenError('Vendors can only generate pickup QR stickers for their own packages');
      }
    } else if (params.actorRole === 'DELIVERY_PARTNER') {
      if (String(assignment.partnerId) !== params.deliveryPartnerId) {
        throw new ForbiddenError('Package is not assigned to this delivery partner');
      }
    } else if (params.actorRole !== 'SUPER_ADMIN') {
      throw new ForbiddenError('Unauthorized to issue package QR token');
    }

    await QRTokenModel.updateMany(
      { packageId: pkg._id, purpose: params.purpose, usedAt: { $exists: false } },
      { $set: { revokedAt: new Date() } }
    );

    const signed = issueSignedQrToken();
    const expiresAt = new Date(Date.now() + 24 * 3600 * 1000);

    await QRTokenModel.create({
      packageId: pkg._id,
      orderId: assignment.orderId,
      shopOrderId: pkg.shopOrderId,
      purpose: params.purpose,
      tokenHash: signed.tokenHash,
      tokenPrefix: signed.tokenPrefix,
      issuedToUserId: params.actorUserId,
      expiresAt,
    });

    const qrDataUrl = await renderQrCodeDataUrl(signed.rawToken);
    return {
      packageId: String(pkg._id),
      packageCode: pkg.packageCode,
      purpose: params.purpose,
      token: signed.rawToken,
      qrDataUrl,
      expiresAt: expiresAt.toISOString(),
    };
  },

  async verifyScannedQrToken(params: {
    rawToken: string;
    purpose: QRPurpose;
    scannerUserId: string;
    scannerRole: RoleType;
    deliveryPartnerId?: string;
    latitude?: number;
    longitude?: number;
  }) {
    const trimmed = params.rawToken.trim();

    const recordAttempt = async (args: {
      result:
        | 'VERIFIED'
        | 'INVALID_TOKEN'
        | 'EXPIRED'
        | 'ALREADY_SCANNED'
        | 'UNAUTHORISED';
      qrTokenId?: string;
      packageId?: string;
      note?: string;
    }) => {
      await QRScanHistoryModel.create({
        qrTokenId: args.qrTokenId,
        packageId: args.packageId,
        scannerUserId: params.scannerUserId,
        purpose: params.purpose,
        result: args.result,
        note: args.note,
        latitude: params.latitude,
        longitude: params.longitude,
        scannedAt: new Date(),
      });
    };

    let pkg: DeliveryPackageDocument | null = null;
    let extraPackagesToVerify: DeliveryPackageDocument[] = [];
    let assignment: DeliveryAssignmentDocument | null = null;
    let tokenRecord: QRTokenDocument | null = null;
    let tokenRecordId: string | undefined;

    if (trimmed.startsWith('ABQR1.')) {
      if (!verifySignedQrStructure(trimmed)) {
        await recordAttempt({
          result: 'INVALID_TOKEN',
          note: 'Malformed or forged QR signature',
        });
        throw new BadRequestError('Invalid QR token signature', 'QR_INVALID');
      }

      const tokenHash = hashQrToken(trimmed);
      tokenRecord = await QRTokenModel.findOne({ tokenHash });

      if (!tokenRecord || tokenRecord.purpose !== params.purpose) {
        await recordAttempt({
          result: 'INVALID_TOKEN',
          qrTokenId: tokenRecord ? String(tokenRecord._id) : undefined,
          packageId: tokenRecord ? String(tokenRecord.packageId) : undefined,
          note: 'Unknown token or purpose mismatch',
        });
        throw new BadRequestError('QR token is invalid for this verification stage', 'QR_INVALID');
      }

      if (tokenRecord.revokedAt || tokenRecord.expiresAt.getTime() <= Date.now()) {
        await recordAttempt({
          result: 'EXPIRED',
          qrTokenId: String(tokenRecord._id),
          packageId: String(tokenRecord.packageId),
          note: tokenRecord.revokedAt ? 'Token revoked' : 'Token expired',
        });
        throw new BadRequestError('QR token has expired or been revoked', 'QR_EXPIRED');
      }

      if (tokenRecord.usedAt || tokenRecord.scanCount >= 1) {
        await recordAttempt({
          result: 'ALREADY_SCANNED',
          qrTokenId: String(tokenRecord._id),
          packageId: String(tokenRecord.packageId),
          note: 'Duplicate scan rejected',
        });
        throw new ConflictError('QR code has already been scanned', 'QR_ALREADY_SCANNED');
      }

      pkg = await DeliveryPackageModel.findById(tokenRecord.packageId);
      if (!pkg) {
        throw new NotFoundError('Associated package not found');
      }

      assignment = await DeliveryAssignmentModel.findById(pkg.assignmentId);
      if (!assignment) {
        throw new NotFoundError('Delivery assignment not found');
      }

      tokenRecordId = String(tokenRecord._id);
    } else {
      // Direct Package Code or Order Number Lookup (e.g., PKG-8602-01, #AB-8602, AB-8602)
      const cleanCode = trimmed.replace(/^#/, '').trim();
      const escapedCode = cleanCode.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');

      pkg = await DeliveryPackageModel.findOne({
        packageCode: { $regex: new RegExp(`^${escapedCode}$`, 'i') },
      });

      if (!pkg) {
        const orderAssignment = await DeliveryAssignmentModel.findOne({
          orderNumber: { $regex: new RegExp(`^#?${escapedCode}$`, 'i') },
        }).lean();

        if (orderAssignment) {
          const allOrderPkgs = await DeliveryPackageModel.find({
            assignmentId: orderAssignment._id,
          });
          if (params.purpose === 'HANDOVER') {
            const unhanded = allOrderPkgs.filter((p) => !p.handoverVerified);
            pkg = unhanded[0] ?? allOrderPkgs[0] ?? null;
            extraPackagesToVerify = unhanded.slice(1);
          } else {
            const unpicked = allOrderPkgs.filter((p) => !p.pickupVerified);
            pkg = unpicked[0] ?? allOrderPkgs[0] ?? null;
          }
        }
      }

      if (!pkg) {
        await recordAttempt({
          result: 'INVALID_TOKEN',
          note: 'Malformed signature or unrecognized package code',
        });
        throw new BadRequestError(`Unrecognized package code or order number '${trimmed}'. Verify the package label and retry.`, 'QR_INVALID');
      }

      assignment = await DeliveryAssignmentModel.findById(pkg.assignmentId);
      if (!assignment) {
        throw new NotFoundError('Delivery assignment not found');
      }
    }

    const isAuthorizedPartner =
      params.scannerRole === 'DELIVERY_PARTNER' &&
      Boolean(params.deliveryPartnerId) &&
      String(assignment.partnerId) === params.deliveryPartnerId;
    const isAdmin = params.scannerRole === 'SUPER_ADMIN';

    if (!isAuthorizedPartner && !isAdmin) {
      await recordAttempt({
        result: 'UNAUTHORISED',
        qrTokenId: tokenRecordId,
        packageId: String(pkg._id),
        note: 'Scanner not assigned to this delivery package',
      });
      throw new ForbiddenError(
        'Unauthorised user cannot verify this delivery package',
        'QR_UNAUTHORISED'
      );
    }

    if (params.purpose === 'PICKUP' && pkg.pickupVerified) {
      await recordAttempt({
        result: 'VERIFIED',
        qrTokenId: tokenRecordId,
        packageId: String(pkg._id),
        note: 'Package already verified for pickup',
      });
      return {
        verified: true,
        purpose: params.purpose,
        packageId: String(pkg._id),
        packageCode: pkg.packageCode,
        verifiedAt: new Date().toISOString(),
        pickupVerified: true,
        handoverVerified: pkg.handoverVerified,
      };
    }

    if (params.purpose === 'HANDOVER' && pkg.handoverVerified) {
      await recordAttempt({
        result: 'VERIFIED',
        qrTokenId: tokenRecordId,
        packageId: String(pkg._id),
        note: 'Package already verified for handover',
      });
      return {
        verified: true,
        purpose: params.purpose,
        packageId: String(pkg._id),
        packageCode: pkg.packageCode,
        verifiedAt: new Date().toISOString(),
        pickupVerified: pkg.pickupVerified,
        handoverVerified: true,
      };
    }

    if (params.purpose === 'HANDOVER' && !pkg.pickupVerified) {
      throw new BadRequestError(
        'Package must complete shop pickup verification before customer handover'
      );
    }

    if (tokenRecord) {
      tokenRecord.usedAt = new Date();
      tokenRecord.scanCount += 1;
      await tokenRecord.save();
    }

    if (params.purpose === 'PICKUP') {
      pkg.pickupVerified = true;
    } else if (params.purpose === 'HANDOVER') {
      pkg.handoverVerified = true;
      for (const siblingPkg of extraPackagesToVerify) {
        if (siblingPkg.pickupVerified && !siblingPkg.handoverVerified) {
          siblingPkg.handoverVerified = true;
          await siblingPkg.save();
          await recordAttempt({
            result: 'VERIFIED',
            packageId: String(siblingPkg._id),
            note: 'Multi-shop sibling package handover verified with order code',
          });
        }
      }
    }
    await pkg.save();

    await recordAttempt({
      result: 'VERIFIED',
      qrTokenId: tokenRecordId,
      packageId: String(pkg._id),
      note: `${params.purpose} verified cleanly`,
    });

    const allPackages = await DeliveryPackageModel.find({
      assignmentId: assignment._id,
    }).lean();

    if (
      params.purpose === 'PICKUP' &&
      allPackages.every((packageItem) => packageItem.pickupVerified)
    ) {
      assignment.status = 'PICKED_UP';
      await assignment.save();

      await DeliveryStatusHistoryModel.create({
        assignmentId: assignment._id,
        status: 'PICKED_UP',
        actorUserId: params.scannerUserId,
        latitude: params.latitude,
        longitude: params.longitude,
        note: 'All shop packages verified via QR at pickup',
      });

      await ShopOrderModel.updateMany(
        { orderId: assignment.orderId, status: { $nin: ['CANCELLED', 'REFUNDED', 'FAILED'] } },
        { $set: { status: 'PICKED_UP' } }
      );
      await OrderModel.findByIdAndUpdate(assignment.orderId, {
        $set: { overallStatus: 'PICKED_UP' },
      });
      await OrderStatusHistoryModel.create({
        orderId: assignment.orderId,
        fromStatus: 'READY_FOR_PICKUP',
        toStatus: 'PICKED_UP',
        changedByUserId: params.scannerUserId,
        note: 'Packages verified via QR at pickup',
      });

      const order = await OrderModel.findById(assignment.orderId)
        .populate('customerId')
        .lean();
      const customer = order?.customerId as unknown as { userId?: unknown } | undefined;
      if (customer?.userId) {
        await notificationsService.createAndQueue({
          userId: String(customer.userId),
          title: `Order ${assignment.orderNumber} Picked Up`,
          body: 'Your packages passed QR pickup verification and are on the way.',
          category: 'DELIVERY_UPDATE',
        });
        emitSocketEvent(`user:${String(customer.userId)}`, 'order:status_updated', {
          orderId: String(assignment.orderId),
          status: 'PICKED_UP',
        });
      }

      emitSocketEvent('admin:operations', 'order:status_updated', {
        orderId: String(assignment.orderId),
        status: 'PICKED_UP',
      });
      if (assignment.buildingId) {
        emitSocketEvent(
          `building:${String(assignment.buildingId)}`,
          'building:delivery_updated',
          {
            orderId: String(assignment.orderId),
            status: 'PICKED_UP',
          }
        );
      }
      const shopOrdersPicked = await ShopOrderModel.find({
        orderId: assignment.orderId,
        status: { $nin: ['CANCELLED', 'REFUNDED', 'FAILED'] },
      })
        .select('shopId')
        .lean();
      for (const so of shopOrdersPicked) {
        emitSocketEvent(`shop:${String(so.shopId)}`, 'order:status_updated', {
          orderId: String(assignment.orderId),
          status: 'PICKED_UP',
        });
      }
    }

    emitSocketEvent(`order:${String(assignment.orderId)}`, 'package:qr_verified', {
      orderId: String(assignment.orderId),
      packageId: String(pkg._id),
      packageCode: pkg.packageCode,
      purpose: params.purpose,
      verifiedAt: new Date().toISOString(),
    });

    return {
      verified: true,
      purpose: params.purpose,
      packageId: String(pkg._id),
      packageCode: pkg.packageCode,
      verifiedAt: new Date().toISOString(),
      pickupVerified: pkg.pickupVerified,
      handoverVerified: pkg.handoverVerified,
    };
  },

  async getScanHistoryForPackage(packageId: string) {
    return QRScanHistoryModel.find({ packageId }).sort({ scannedAt: -1 }).lean();
  },
};
