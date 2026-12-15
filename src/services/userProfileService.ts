import { z } from 'zod';
import { type RoleType } from '@/constants/domainRules';
import {
  BuildingAdminModel,
  CustomerModel,
  DeliveryPartnerModel,
  ShopModel,
  UserModel,
  UserProfileModel,
  VendorModel,
} from '@/models';
import { recordAuditEvent } from '@/services/auditService';
import { resolveOptionalUploadedImageUrl } from '@/services/imageUploadService';
import { BadRequestError, ConflictError, NotFoundError } from '@/utils/errors';
import { extractInitials, normalizeIndianPhone } from '@/utils/phone';

const ROLE_ENUM_TO_CLIENT_SLUG: Record<RoleType, string> = {
  CUSTOMER: 'customer',
  VENDOR: 'vendor',
  DELIVERY_PARTNER: 'delivery',
  SUPER_ADMIN: 'super-admin',
  BUILDING_ADMIN: 'building-admin',
};

export const profileDetailsUpdateSchema = z.object({
  firstName: z.string().trim().min(1).max(60).optional(),
  lastName: z.string().trim().max(60).optional(),
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().min(10).max(16).optional(),
  email: z.string().trim().email().optional().or(z.literal('')),
  avatarUrl: z.string().trim().max(5_000_000).nullable().optional(),
  zone: z.string().trim().min(2).max(120).optional().or(z.literal('')),
  shopName: z.string().trim().min(2).max(160).optional().or(z.literal('')),
  designation: z.string().trim().min(2).max(80).optional().or(z.literal('')),
  vehicleType: z.string().trim().min(2).max(60).optional().or(z.literal('')),
  vehicleNumber: z.string().trim().max(40).optional(),
});

export type ProfileDetailsUpdateInput = z.infer<typeof profileDetailsUpdateSchema>;

export interface UpdateAccountProfileParams extends ProfileDetailsUpdateInput {
  targetUserId: string;
  actorUserId: string;
  actorRole: RoleType;
  auditAction: string;
}

/**
 * Shared profile update pipeline used by both self-service `/users/me`
 * and Super Admin `/admin/users/:userId`. Enforces phone/email uniqueness
 * and syncs role-specific metadata atomically without privilege escalation.
 */
export async function updateAccountProfileDetails(params: UpdateAccountProfileParams) {
  const user = await UserModel.findOne({
    _id: params.targetUserId,
    deletedAt: { $exists: false },
  });
  if (!user) throw new NotFoundError('User not found');

  if (params.phone !== undefined) {
    const normalizedPhone = normalizeIndianPhone(params.phone);
    if (normalizedPhone !== user.phone) {
      const phoneTaken = await UserModel.findOne({
        _id: { $ne: user._id },
        phone: normalizedPhone,
        deletedAt: { $exists: false },
      }).lean();
      if (phoneTaken) {
        throw new ConflictError('Another user already uses this phone number');
      }
      user.phone = normalizedPhone;
    }
  }

  if (params.email !== undefined) {
    const trimmedEmail = params.email.trim().toLowerCase();
    if (trimmedEmail) {
      if (trimmedEmail !== (user.email ?? '').toLowerCase()) {
        const emailTaken = await UserModel.findOne({
          _id: { $ne: user._id },
          email: trimmedEmail,
          deletedAt: { $exists: false },
        }).lean();
        if (emailTaken) {
          throw new ConflictError('Another user already uses this email address');
        }
      }
      user.email = trimmedEmail;
    }
  }

  await user.save();

  const existingProfile = await UserProfileModel.findOne({ userId: user._id });
  const nextFirst = params.firstName?.trim() ?? existingProfile?.firstName ?? '';
  const nextLast = params.lastName?.trim() ?? existingProfile?.lastName ?? '';
  const resolvedFullName =
    params.fullName?.trim() ||
    [nextFirst, nextLast].filter(Boolean).join(' ').trim() ||
    existingProfile?.fullName ||
    'Apna Bazaar User';
  if (resolvedFullName.length < 2) {
    throw new BadRequestError('Full name must be at least 2 characters');
  }

  let shouldClearAvatar = false;
  let resolvedAvatarUrl: string | undefined;
  if (params.avatarUrl === null || params.avatarUrl === '') {
    shouldClearAvatar = true;
  } else if (params.avatarUrl !== undefined) {
    resolvedAvatarUrl = await resolveOptionalUploadedImageUrl(
      params.avatarUrl,
      'avatars',
      `user-${String(user._id)}`
    );
    if (!resolvedAvatarUrl) {
      throw new BadRequestError('Provide a valid profile image URL or uploaded photo');
    }
  }

  const tokens = resolvedFullName.split(/\s+/).filter(Boolean);
  await UserProfileModel.findOneAndUpdate(
    { userId: user._id },
    {
      $set: {
        firstName: nextFirst || tokens[0],
        lastName: nextLast || (tokens.length > 1 ? tokens.slice(1).join(' ') : ''),
        fullName: resolvedFullName,
        initials: extractInitials(resolvedFullName),
        ...(resolvedAvatarUrl ? { avatarUrl: resolvedAvatarUrl } : {}),
      },
      ...(shouldClearAvatar ? { $unset: { avatarUrl: 1 } } : {}),
    },
    { upsert: true, new: true }
  );

  if (user.primaryRole === 'CUSTOMER' && params.zone?.trim()) {
    await CustomerModel.findOneAndUpdate(
      { userId: user._id },
      { $set: { zone: params.zone.trim() } }
    );
  } else if (user.primaryRole === 'VENDOR') {
    const vendor = await VendorModel.findOneAndUpdate(
      { userId: user._id },
      { $set: { ownerName: resolvedFullName } },
      { new: true }
    ).lean();
    if (vendor && (params.shopName?.trim() || params.zone?.trim())) {
      await ShopModel.findOneAndUpdate(
        { vendorId: vendor._id },
        {
          $set: {
            ...(params.shopName?.trim() ? { name: params.shopName.trim() } : {}),
            ...(params.zone?.trim() ? { area: params.zone.trim() } : {}),
          },
        }
      );
    }
  } else if (user.primaryRole === 'DELIVERY_PARTNER') {
    const updates: Record<string, string> = {};
    if (params.zone?.trim()) updates.zone = params.zone.trim();
    if (params.vehicleType?.trim()) updates.vehicleType = params.vehicleType.trim();
    if (params.vehicleNumber !== undefined) updates.vehicleNumber = params.vehicleNumber.trim();
    if (Object.keys(updates).length > 0) {
      await DeliveryPartnerModel.findOneAndUpdate(
        { userId: user._id },
        { $set: updates }
      );
    }
  } else if (user.primaryRole === 'BUILDING_ADMIN' && params.designation?.trim()) {
    await BuildingAdminModel.findOneAndUpdate(
      { userId: user._id },
      { $set: { designation: params.designation.trim() } }
    );
  }

  await recordAuditEvent({
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    action: params.auditAction,
    resourceType: 'User',
    resourceId: String(user._id),
    details: { targetRole: user.primaryRole },
  });

  return {
    id: String(user._id),
    role: ROLE_ENUM_TO_CLIENT_SLUG[user.primaryRole],
    fullName: resolvedFullName,
    phone: user.phone,
    email: user.email ?? '',
  };
}
