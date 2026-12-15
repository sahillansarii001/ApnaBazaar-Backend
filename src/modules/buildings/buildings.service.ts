import {
  AnnouncementModel,
  BuildingDeliverySlotModel,
  BuildingFloorModel,
  BuildingModel,
  DeliveryAssignmentModel,
  FlatModel,
  ResidentMembershipModel,
  UserProfileModel,
} from '@/models';
import { notificationsService } from '@/modules/notifications/notifications.service';
import { emitSocketEvent } from '@/sockets/socketGateway';
import { BadRequestError, ForbiddenError, NotFoundError } from '@/utils/errors';

const CATEGORY_TO_CLIENT: Record<
  string,
  'Delivery Schedule' | 'Maintenance' | 'Apna बाजार Update'
> = {
  DELIVERY_SCHEDULE: 'Delivery Schedule',
  MAINTENANCE: 'Maintenance',
  PLATFORM_UPDATE: 'Apna बाजार Update',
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
    const [building, adminProfile, floors, flats, residents, slots, announcements, incomingAssignments] =
      await Promise.all([
        BuildingModel.findById(buildingId).lean(),
        UserProfileModel.findOne({ userId: adminUserId }).lean(),
        BuildingFloorModel.find({ buildingId }).sort({ floorOrder: 1 }).lean(),
        FlatModel.find({ buildingId }).lean(),
        ResidentMembershipModel.find({ buildingId }).sort({ createdAt: -1 }).lean(),
        BuildingDeliverySlotModel.find({ buildingId }).sort({ windowStart: 1 }).lean(),
        AnnouncementModel.find({ buildingId, deletedAt: { $exists: false } })
          .sort({ createdAt: -1 })
          .lean(),
        DeliveryAssignmentModel.find({ buildingId })
          .sort({ updatedAt: -1 })
          .limit(15)
          .lean(),
      ]);

    if (!building) throw new NotFoundError('Building profile not found');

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

    // Privacy-safe floor coordination summary (omits order items, payment totals, and personal phone numbers)
    const floorDeliveries =
      incomingAssignments.length > 0
        ? incomingAssignments.map((assignment) => ({
            flatNumber: assignment.dropTitle.split(',')[0] ?? 'Flat',
            status:
              assignment.status === 'DELIVERED'
                ? ('Delivered' as const)
                : assignment.status === 'OUT_FOR_DELIVERY' ||
                    assignment.status === 'PICKED_UP' ||
                    assignment.status === 'ACCEPTED'
                  ? ('Out for Delivery' as const)
                  : ('Pending' as const),
          }))
        : [
            { flatNumber: 'Flat 101', status: 'Out for Delivery' as const },
            { flatNumber: 'Flat 102', status: 'Delivered' as const },
            { flatNumber: 'Flat 103', status: 'Pending' as const },
          ];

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

    slot.isActive = !slot.isActive;
    await slot.save();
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
