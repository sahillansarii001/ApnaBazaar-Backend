import {
  AnnouncementModel,
  BuildingDeliverySlotModel,
  BuildingFloorModel,
  BuildingModel,
  DeliveryAssignmentModel,
  DeliveryPackageModel,
  DeliveryStopModel,
  FlatModel,
  ResidentMembershipModel,
  UserProfileModel,
} from '@/models';
import { notificationsService } from '@/modules/notifications/notifications.service';
import { emitSocketEvent } from '@/sockets/socketGateway';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '@/utils/errors';

const CATEGORY_TO_CLIENT: Record<
  string,
  'Delivery Schedule' | 'Maintenance' | 'Apna बाजार Update'
> = {
  DELIVERY_SCHEDULE: 'Delivery Schedule',
  MAINTENANCE: 'Maintenance',
  PLATFORM_UPDATE: 'Apna बाजार Update',
};

const ASSIGNMENT_TO_BUILDING_STAGE: Record<string, string> = {
  PENDING_ACCEPTANCE: 'Confirmed',
  ACCEPTED: 'Partner Assigned',
  PICKED_UP: 'Picked Up',
  OUT_FOR_DELIVERY: 'Out for Delivery',
  DELIVERED: 'Delivered',
};

export const buildingsService = {
  async listPublicBuildings() {
    return BuildingModel.find({
      approvalStatus: 'APPROVED',
      deletedAt: { $exists: false },
    })
      .select('id name societyFullName area addressLine city pinCode gateInstructions')
      .lean();
  },

  async getDashboardSnapshot(buildingId: string, adminUserId: string) {
    const building = await BuildingModel.findById(buildingId).lean();
    if (!building) throw new NotFoundError('Building profile not found');

    const escapedShort = building.name
      .trim()
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const escapedFull = (building.societyFullName ?? '')
      .trim()
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const nameMatchers = [
      ...(escapedShort ? [{ dropTitle: { $regex: escapedShort, $options: 'i' } }, { dropAddressLine: { $regex: escapedShort, $options: 'i' } }] : []),
      ...(escapedFull ? [{ dropTitle: { $regex: escapedFull, $options: 'i' } }, { dropAddressLine: { $regex: escapedFull, $options: 'i' } }] : []),
    ];

    const [adminProfile, floors, flats, residents, slots, announcements, incomingAssignments] =
      await Promise.all([
        UserProfileModel.findOne({ userId: adminUserId }).lean(),
        BuildingFloorModel.find({ buildingId }).sort({ floorOrder: 1 }).lean(),
        FlatModel.find({ buildingId }).lean(),
        ResidentMembershipModel.find({ buildingId }).sort({ createdAt: -1 }).lean(),
        BuildingDeliverySlotModel.find({ buildingId }).sort({ windowStart: 1 }).lean(),
        AnnouncementModel.find({ buildingId, deletedAt: { $exists: false } })
          .sort({ createdAt: -1 })
          .lean(),
        DeliveryAssignmentModel.find({
          status: { $ne: 'CANCELLED' },
          $or: [{ buildingId }, ...nameMatchers],
        })
          .populate({
            path: 'partnerId',
            populate: { path: 'userId', select: 'phone' },
          })
          .sort({ updatedAt: -1 })
          .limit(20)
          .lean(),
      ]);

    const statusLabelMap: Record<string, 'Verified' | 'Vacant' | 'Pending'> = {
      VERIFIED: 'Verified',
      VACANT: 'Vacant',
      PENDING: 'Pending',
    };

    const mappedFloors = floors.map((floor) => ({
      id: String(floor._id),
      name: floor.name,
      flats: flats
        .filter((flat) => String(flat.floorId) === String(floor._id))
        .map((flat) => ({
          id: String(flat._id),
          flatNumber: flat.flatNumber,
          residentName: flat.residentName,
          occupancyText:
            flat.occupancyStatus === 'VACANT'
              ? 'No resident assigned'
              : flat.occupancyStatus === 'PENDING'
                ? `${flat.residentName} • Requested verification`
                : `${flat.residentName} • Occupied`,
          status: statusLabelMap[flat.occupancyStatus] ?? 'Vacant',
        })),
    }));

    const residentStatusMap: Record<string, 'pending' | 'verified' | 'rejected'> = {
      PENDING: 'pending',
      APPROVED: 'verified',
      REJECTED: 'rejected',
      DOCS_REQUESTED: 'pending',
    };

    const mappedResidents = residents.map((resident) => ({
      id: String(resident._id),
      initials: resident.fullName
        .split(/\s+/)
        .map((p) => p[0])
        .join('')
        .slice(0, 2)
        .toUpperCase(),
      fullName: resident.fullName,
      flatInfo: resident.flatInfo,
      maskedPhone: resident.maskedPhone,
      documentNote: resident.documentNote,
      status: residentStatusMap[resident.status] ?? 'pending',
    }));

    const assignmentIds = incomingAssignments.map((a) => a._id);
    const partnerUserIds = incomingAssignments
      .map((a) => {
        const partner = a.partnerId as unknown as { userId?: { _id?: unknown } } | undefined;
        return partner?.userId?._id ? String(partner.userId._id) : '';
      })
      .filter(Boolean);

    const [pickupStops, packages, partnerProfiles] = await Promise.all([
      assignmentIds.length > 0
        ? DeliveryStopModel.find({
            assignmentId: { $in: assignmentIds },
            stopType: 'PICKUP',
          }).lean()
        : Promise.resolve([]),
      assignmentIds.length > 0
        ? DeliveryPackageModel.find({ assignmentId: { $in: assignmentIds } }).lean()
        : Promise.resolve([]),
      partnerUserIds.length > 0
        ? UserProfileModel.find({ userId: { $in: partnerUserIds } }).lean()
        : Promise.resolve([]),
    ]);

    const partnerProfileByUserId = new Map(
      partnerProfiles.map((p) => [String(p.userId), p])
    );

    // Privacy-safe building delivery overview (omits item names, prices, and customer phone numbers)
    const incomingDeliveries = incomingAssignments.map((assignment) => {
      const partner = assignment.partnerId as unknown as
        | {
            partnerCode?: string;
            vehicleType?: string;
            vehicleNumber?: string;
            userId?: { _id?: unknown; phone?: string };
          }
        | undefined;
      const partnerUid = partner?.userId?._id ? String(partner.userId._id) : '';
      const partnerProfile = partnerUid
        ? partnerProfileByUserId.get(partnerUid)
        : undefined;
      const assignmentShops = pickupStops
        .filter((stop) => String(stop.assignmentId) === String(assignment._id))
        .map((stop) => stop.title);
      const pkgsCount = packages.filter(
        (pkg) => String(pkg.assignmentId) === String(assignment._id)
      ).length;

      return {
        assignmentId: String(assignment._id),
        orderNumber: assignment.orderNumber,
        dropFlatLabel: assignment.dropTitle.split(',')[0] ?? 'Resident Flat',
        shopSummary:
          assignmentShops.length > 0 ? assignmentShops.join(' + ') : 'Local Shop',
        packagesCount: pkgsCount || 1,
        partnerName: partnerProfile?.fullName ?? 'Awaiting Partner Claim',
        partnerPhone: partner?.userId?.phone ?? '',
        partnerVehicle: partner?.vehicleType
          ? partner.vehicleNumber
            ? `${partner.vehicleType} (${partner.vehicleNumber})`
            : partner.vehicleType
          : '',
        etaMinutes: assignment.estMinutes,
        status: assignment.status,
        statusLabel:
          ASSIGNMENT_TO_BUILDING_STAGE[assignment.status] ?? assignment.tagLabel,
      };
    });

    const floorDeliveries = incomingAssignments.map((assignment) => ({
      flatNumber: assignment.dropTitle.split(',')[0] ?? 'Flat',
      status:
        assignment.status === 'DELIVERED'
          ? ('Delivered' as const)
          : assignment.status === 'OUT_FOR_DELIVERY' ||
              assignment.status === 'PICKED_UP' ||
              assignment.status === 'ACCEPTED'
            ? ('Out for Delivery' as const)
            : ('Pending' as const),
    }));

    return {
      buildingName: building.name,
      societyFullName: building.societyFullName,
      address: building.addressLine,
      imageUrl: building.imageUrl,
      adminName: adminProfile?.fullName ?? 'Building Admin',
      approvalStatus: building.approvalStatus,
      totalFlatsCount: flats.length > 0 ? flats.length : (building.totalFlats ?? 0),
      declaredFloorsCount: building.totalFloors ?? floors.length,
      verifiedResidentsCount: residents.filter((r) => r.status === 'APPROVED').length,
      floors: mappedFloors,
      residents: mappedResidents,
      windows: slots.map((slot) => ({
        id: String(slot._id),
        title: slot.title,
        bookedCount: slot.bookedCount,
        capacityCount: slot.capacityCount,
        status: slot.isActive ? ('Active' as const) : ('Open' as const),
      })),
      incomingDeliveries,
      floorDeliveries,
      announcements: announcements.map((ann) => ({
        id: String(ann._id),
        category: CATEGORY_TO_CLIENT[ann.category] ?? 'Delivery Schedule',
        timestampLabel: ann.createdAt.toLocaleDateString('en-IN', {
          day: '2-digit',
          month: 'short',
        }),
        title: ann.title,
        body: ann.body,
        recipientCount: ann.recipientCount,
      })),
    };
  },

  async addFloor(buildingId: string, name: string) {
    const count = await BuildingFloorModel.countDocuments({ buildingId });
    return BuildingFloorModel.create({
      buildingId,
      name: name.trim(),
      floorOrder: count,
    });
  },

  async addFlat(
    buildingId: string,
    floorId: string,
    payload: { flatNumber: string; residentName?: string; occupancyType?: 'Owner' | 'Renter' | 'Vacant'; phone?: string } | string
  ) {
    const floor = await BuildingFloorModel.findOne({ _id: floorId, buildingId }).lean();
    if (!floor) throw new NotFoundError('Floor not found in building');

    const flatNumber = typeof payload === 'string' ? payload : payload.flatNumber;
    const residentName = typeof payload === 'string' ? 'Unassigned' : (payload.residentName?.trim() || 'Unassigned');
    const occupancyType = typeof payload === 'string' ? 'Vacant' : (payload.occupancyType || 'Vacant');
    const occupancyStatus = occupancyType === 'Vacant' ? 'VACANT' : 'VERIFIED';
    const finalResidentName = occupancyStatus === 'VACANT' ? 'Unassigned' : `${residentName} (${occupancyType})`;

    return FlatModel.create({
      buildingId,
      floorId: floor._id,
      flatNumber: flatNumber.trim(),
      residentName: finalResidentName,
      occupancyStatus,
    });
  },

  async toggleDeliverySlot(buildingId: string, slotId: string) {
    const slot = await BuildingDeliverySlotModel.findOne({
      _id: slotId,
      buildingId,
    });
    if (!slot) throw new NotFoundError('Delivery slot not found');

    if (!slot.isActive) {
      const conflictingSlot = await BuildingDeliverySlotModel.findOne({
        buildingId,
        _id: { $ne: slot._id },
        title: slot.title,
        isActive: true,
      });
      if (conflictingSlot) {
        throw new ConflictError(
          `Delivery slot conflict: An active delivery window '${slot.title}' is already enabled for this building`
        );
      }
    }

    slot.isActive = !slot.isActive;
    await slot.save();

    emitSocketEvent(`building:${buildingId}`, 'building:slot_toggled', {
      slotId: String(slot._id),
      isActive: slot.isActive,
    });

    return slot.toObject();
  },

  async updateBuildingProfile(
    buildingId: string,
    updates: { buildingName?: string; address?: string; gateInstructions?: string }
  ) {
    const patch: Record<string, unknown> = {};
    if (updates.buildingName) patch.name = updates.buildingName.trim();
    if (updates.address) patch.addressLine = updates.address.trim();
    if (updates.gateInstructions) patch.gateInstructions = updates.gateInstructions.trim();

    const updated = await BuildingModel.findByIdAndUpdate(
      buildingId,
      { $set: patch },
      { new: true }
    ).lean();
    if (!updated) throw new NotFoundError('Building not found');
    return updated;
  },

  async reviewResidentMembership(params: {
    buildingId: string;
    membershipId: string;
    reviewerUserId: string;
    decision: 'APPROVED' | 'REJECTED';
  }) {
    const membership = await ResidentMembershipModel.findOne({
      _id: params.membershipId,
      buildingId: params.buildingId,
    });
    if (!membership) throw new NotFoundError('Resident request not found');

    membership.status = params.decision;
    membership.reviewedById = params.reviewerUserId as never;
    membership.reviewedAt = new Date();
    await membership.save();

    if (params.decision === 'APPROVED') {
      const flatMatch = membership.flatInfo.match(/Flat\s+[A-Za-z0-9-]+/i);
      if (flatMatch) {
        await FlatModel.findOneAndUpdate(
          { buildingId: params.buildingId, flatNumber: flatMatch[0] },
          {
            $set: {
              residentName: membership.fullName,
              occupancyStatus: 'VERIFIED',
            },
          }
        );
      }
    }

    await notificationsService.createAndQueue({
      userId: String(membership.userId),
      title:
        params.decision === 'APPROVED'
          ? 'Building Residency Verified'
          : 'Building Residency Update',
      body:
        params.decision === 'APPROVED'
          ? `Your residency request for ${membership.flatInfo} has been approved.`
          : `Your residency request for ${membership.flatInfo} was not approved.`,
      category: 'RESIDENT_APPROVAL',
    });

    emitSocketEvent(`building:${params.buildingId}`, 'building:resident_reviewed', {
      membershipId: String(membership._id),
      status: membership.status,
    });

    return membership.toObject();
  },

  async assertBuildingAdminOwns(buildingAdminBuildingId: string | undefined, targetId: string) {
    if (!buildingAdminBuildingId || buildingAdminBuildingId !== targetId) {
      throw new ForbiddenError('Access limited to your assigned residential building');
    }
  },

  validateAnnouncementCategory(categoryLabel: string) {
    if (categoryLabel === 'Delivery Schedule' || categoryLabel === 'DELIVERY_SCHEDULE') {
      return 'DELIVERY_SCHEDULE' as const;
    }
    if (categoryLabel === 'Maintenance' || categoryLabel === 'MAINTENANCE') {
      return 'MAINTENANCE' as const;
    }
    if (categoryLabel === 'Apna बाजार Update' || categoryLabel === 'PLATFORM_UPDATE') {
      return 'PLATFORM_UPDATE' as const;
    }
    throw new BadRequestError('Unsupported announcement category');
  },
};
