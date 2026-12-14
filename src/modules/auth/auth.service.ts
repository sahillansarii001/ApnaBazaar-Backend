import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { Schema, model, models, type Document, type Types } from 'mongoose';
import {
  CLIENT_SLUG_TO_ROLE_ENUM,
  ROLE_ENUM_TO_CLIENT_SLUG,
  type ClientRoleSlug,
  type RoleType,
} from '@/constants/domainRules';
import { dispatchEmailNotification } from '@/integrations/messaging/notificationChannelsAdapter';
import {
  issueAppAccessToken,
  syncUserWithSupabaseAuth,
  verifySupabaseOrAppToken,
} from '@/integrations/supabase/supabaseAuthAdapter';
import {
  AddressModel,
  BuildingAdminModel,
  BuildingModel,
  CustomerModel,
  DeliveryPartnerModel,
  ShopModel,
  UserModel,
  UserProfileModel,
  UserRoleAssignmentModel,
  VendorModel,
} from '@/models';
import { recordAuditEvent } from '@/services/auditService';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '@/utils/errors';
import { extractInitials, normalizeIndianPhone } from '@/utils/phone';

interface OtpChallengeDoc extends Document {
  _id: Types.ObjectId;
  phone: string;
  purpose: 'LOGIN' | 'RECOVERY';
  codeHash: string;
  expiresAt: Date;
  attempts: number;
  consumedAt?: Date;
}

const otpChallengeSchema = new Schema<OtpChallengeDoc>(
  {
    phone: { type: String, required: true, index: true },
    purpose: { type: String, enum: ['LOGIN', 'RECOVERY'], required: true },
    codeHash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    attempts: { type: Number, default: 0 },
    consumedAt: { type: Date },
  },
  { timestamps: true }
);

const OtpChallengeModel =
  models.OtpChallenge || model<OtpChallengeDoc>('OtpChallenge', otpChallengeSchema);

export interface ClientUserSessionPayload {
  id: string;
  role: ClientRoleSlug;
  fullName: string;
  phone: string;
  email?: string | null;
  buildingName: string;
  flatLabel: string;
  addressLine: string;
  token: string;
}

function hashOtpCode(code: string, phone: string): string {
  return crypto.createHash('sha256').update(`${phone}:${code}`).digest('hex');
}

async function buildHydratedSessionPayload(
  userId: string,
  activeRole: RoleType,
  token: string
): Promise<ClientUserSessionPayload> {
  const [user, profile, customer, vendor, partner, buildingAdmin] = await Promise.all([
    UserModel.findById(userId).lean(),
    UserProfileModel.findOne({ userId }).lean(),
    CustomerModel.findOne({ userId }).lean(),
    VendorModel.findOne({ userId }).lean(),
    DeliveryPartnerModel.findOne({ userId }).lean(),
    BuildingAdminModel.findOne({ userId }).lean(),
  ]);

  if (!user) {
    throw new NotFoundError('User account not found');
  }

  let buildingName = 'Apna बाजार HQ';
  let flatLabel = 'Bengaluru Operations';
  let addressLine = 'Central Operations Control';

  if (activeRole === 'CUSTOMER' && customer) {
    const defaultAddress = await AddressModel.findOne({
      customerId: customer._id,
      deletedAt: { $exists: false },
    })
      .sort({ isDefault: -1, createdAt: 1 })
      .lean();
    buildingName = defaultAddress?.buildingName ?? 'Green Park Residency';
    flatLabel = defaultAddress
      ? `${defaultAddress.flatNumber}, ${defaultAddress.area}, ${defaultAddress.city}`
      : 'Flat 402, Indiranagar, Bengaluru';
    addressLine = defaultAddress?.street ?? '100 Feet Road, Indiranagar, Bengaluru';
  } else if (activeRole === 'VENDOR' && vendor) {
    const shop = await ShopModel.findOne({ vendorId: vendor._id }).lean();
    buildingName = shop?.addressLine ?? 'Indiranagar, Bengaluru';
    flatLabel = shop?.area ?? 'Indiranagar';
    addressLine = shop?.addressLine ?? 'Local Kirana Shop';
  } else if (activeRole === 'DELIVERY_PARTNER' && partner) {
    buildingName = partner.zone;
    flatLabel = `Partner ID • ${partner.partnerCode}`;
    addressLine = partner.zone;
  } else if (activeRole === 'BUILDING_ADMIN' && buildingAdmin) {
    const building = await BuildingModel.findById(buildingAdmin.buildingId).lean();
    buildingName = building?.societyFullName ?? 'Green Heights Society';
    flatLabel = building?.area ?? 'Indiranagar';
    addressLine = building?.addressLine ?? '100 Feet Road, Indiranagar';
  }

  return {
    id: String(user._id),
    role: ROLE_ENUM_TO_CLIENT_SLUG[activeRole],
    fullName: profile?.fullName ?? 'Apna Bazaar User',
    phone: user.phone,
    email: user.email,
    buildingName,
    flatLabel,
    addressLine,
    token,
  };
}

export const authService = {
  async registerAccount(params: {
    fullName: string;
    phone: string;
    email?: string;
    password: string;
    role: 'customer' | 'vendor' | 'delivery' | 'building-admin';
    buildingName?: string;
    flatNumber?: string;
  }): Promise<ClientUserSessionPayload> {
    const normalizedPhone = normalizeIndianPhone(params.phone);
    const existing = await UserModel.findOne({ phone: normalizedPhone }).lean();
    if (existing) {
      throw new ConflictError('An account with this mobile number already exists');
    }

    if (params.email) {
      const emailTaken = await UserModel.findOne({
        email: params.email.toLowerCase(),
      }).lean();
      if (emailTaken) {
        throw new ConflictError('An account with this email already exists');
      }
    }

    const mappedRole = CLIENT_SLUG_TO_ROLE_ENUM[params.role];
    const passwordHash = await bcrypt.hash(params.password, 10);
    const supabaseAuthId = await syncUserWithSupabaseAuth({
      phone: normalizedPhone,
      email: params.email,
      password: params.password,
      fullName: params.fullName,
    });

    const user = await UserModel.create({
      phone: normalizedPhone,
      email: params.email?.toLowerCase(),
      passwordHash,
      supabaseAuthId: supabaseAuthId ?? undefined,
      primaryRole: mappedRole,
      accountStatus: 'ACTIVE',
      lastLoginAt: new Date(),
    });

    await UserRoleAssignmentModel.create({
      userId: user._id,
      role: mappedRole,
      isActive: true,
    });

    await UserProfileModel.create({
      userId: user._id,
      fullName: params.fullName.trim(),
      initials: extractInitials(params.fullName),
    });

    if (mappedRole === 'CUSTOMER') {
      const customer = await CustomerModel.create({ userId: user._id });
      const matchingBuilding = params.buildingName
        ? await BuildingModel.findOne({
            name: { $regex: params.buildingName.trim(), $options: 'i' },
          }).lean()
        : null;

      await AddressModel.create({
        customerId: customer._id,
        buildingId: matchingBuilding?._id,
        label: 'Home',
        name: params.fullName.trim(),
        phoneNumber: normalizedPhone,
        buildingName: params.buildingName?.trim() || 'Green Park Residency',
        flatNumber: params.flatNumber?.trim() || 'Flat 101',
        street: matchingBuilding?.addressLine ?? 'Indiranagar, Bengaluru',
        area: matchingBuilding?.area ?? 'Indiranagar',
        city: 'Bengaluru',
        pinCode: '560038',
        isDefault: true,
      });
    } else if (mappedRole === 'VENDOR') {
      const vendor = await VendorModel.create({
        userId: user._id,
        ownerName: params.fullName.trim(),
        approvalStatus: 'PENDING',
      });
      await ShopModel.create({
        vendorId: vendor._id,
        code: `APP-VND-${Math.floor(1000 + Math.random() * 8999)}`,
        name: params.buildingName?.trim() || `${params.fullName.trim()} Grocery`,
        addressLine: 'Bengaluru',
        area: 'Indiranagar',
        approvalStatus: 'PENDING',
        isOpen: false,
      });
    } else if (mappedRole === 'DELIVERY_PARTNER') {
      await DeliveryPartnerModel.create({
        userId: user._id,
        partnerCode: `DEL-${Math.floor(500 + Math.random() * 499)}`,
        zone: params.buildingName?.trim() || 'Indiranagar Zone',
        verificationStatus: 'PENDING',
        isOnline: false,
      });
    } else if (mappedRole === 'BUILDING_ADMIN') {
      const newBuilding = await BuildingModel.create({
        code: `BLD-${Math.floor(1000 + Math.random() * 8999)}`,
        name: params.buildingName?.trim() || 'New Society',
        societyFullName: params.buildingName?.trim() || 'New Residential Society',
        addressLine: 'Bengaluru',
        area: 'Indiranagar',
        approvalStatus: 'PENDING',
      });
      await BuildingAdminModel.create({
        userId: user._id,
        buildingId: newBuilding._id,
        isPrimary: true,
      });
    }

    const token = issueAppAccessToken({
      userId: String(user._id),
      phone: user.phone,
      activeRole: mappedRole,
    });

    await recordAuditEvent({
      actorUserId: String(user._id),
      actorRole: mappedRole,
      action: 'USER_REGISTERED',
      resourceType: 'User',
      resourceId: String(user._id),
    });

    return buildHydratedSessionPayload(String(user._id), mappedRole, token);
  },

  async login(params: {
    identifier?: string;
    phone?: string;
    email?: string;
    password?: string;
    supabaseAccessToken?: string;
    role?: ClientRoleSlug;
  }): Promise<ClientUserSessionPayload> {
    let user = null;
    const rawIdentifier = params.identifier?.trim();
    const resolvedEmail =
      params.email?.trim() || (rawIdentifier?.includes('@') ? rawIdentifier : undefined);
    const resolvedPhone =
      params.phone?.trim() ||
      (rawIdentifier && !rawIdentifier.includes('@') ? rawIdentifier : undefined);

    if (params.supabaseAccessToken) {
      const claims = await verifySupabaseOrAppToken(params.supabaseAccessToken);
      user = await UserModel.findOne({
        deletedAt: { $exists: false },
        $or: [
          ...(claims.subject ? [{ supabaseAuthId: claims.subject }] : []),
          ...(claims.phone ? [{ phone: normalizeIndianPhone(claims.phone) }] : []),
          ...(claims.email ? [{ email: claims.email.toLowerCase() }] : []),
        ],
      });
    } else if (resolvedPhone || resolvedEmail) {
      if (!params.password) {
        throw new BadRequestError('Password is required for login');
      }
      const query = resolvedPhone
        ? { phone: normalizeIndianPhone(resolvedPhone), deletedAt: { $exists: false } }
        : { email: resolvedEmail?.toLowerCase(), deletedAt: { $exists: false } };

      user = await UserModel.findOne(query);
      if (!user || !user.passwordHash) {
        throw new UnauthorizedError('Invalid email/phone or password');
      }

      const passwordMatches = await bcrypt.compare(params.password, user.passwordHash);
      if (!passwordMatches) {
        throw new UnauthorizedError('Invalid email/phone or password');
      }
    } else {
      throw new BadRequestError('Provide email or mobile number with password');
    }

    if (!user) {
      throw new UnauthorizedError('Account not found');
    }

    if (user.accountStatus === 'BLOCKED' || user.accountStatus === 'SUSPENDED') {
      throw new ForbiddenError(`Account is ${user.accountStatus.toLowerCase()}`);
    }

    const roleAssignments = await UserRoleAssignmentModel.find({
      userId: user._id,
      isActive: true,
    }).lean();
    const userRoles =
      roleAssignments.length > 0
        ? roleAssignments.map((row) => row.role)
        : [user.primaryRole];

    const requestedRoleEnum = params.role ? CLIENT_SLUG_TO_ROLE_ENUM[params.role] : undefined;
    if (requestedRoleEnum && !userRoles.includes(requestedRoleEnum)) {
      throw new ForbiddenError(
        `This account is registered as ${ROLE_ENUM_TO_CLIENT_SLUG[user.primaryRole]} and cannot access ${params.role}`
      );
    }

    const activeRole = requestedRoleEnum ?? user.primaryRole;
    user.lastLoginAt = new Date();
    await user.save();

    const token = issueAppAccessToken({
      userId: String(user._id),
      phone: user.phone,
      activeRole,
    });

    return buildHydratedSessionPayload(String(user._id), activeRole, token);
  },

  async requestOtp(params: { phone: string; purpose: 'LOGIN' | 'RECOVERY' }) {
    const normalizedPhone = normalizeIndianPhone(params.phone);
    const user = await UserModel.findOne({ phone: normalizedPhone, deletedAt: { $exists: false } }).lean();
    if (!user) {
      throw new NotFoundError('No registered account found for this mobile number');
    }

    const numericOtp = String(crypto.randomInt(100000, 999999));
    await OtpChallengeModel.create({
      phone: normalizedPhone,
      purpose: params.purpose,
      codeHash: hashOtpCode(numericOtp, normalizedPhone),
      expiresAt: new Date(Date.now() + 5 * 60 * 1000),
    });

    const emailResult = await dispatchEmailNotification({
      toEmail: user.email,
      subject: 'Your Apna Bazaar Verification Code',
      textBody: `Your Apna Bazaar verification code is ${numericOtp}. Valid for 5 minutes.`,
    });

    return {
      phone: normalizedPhone,
      purpose: params.purpose,
      expiresInSeconds: 300,
      emailDispatched: emailResult.delivered,
    };
  },

  async verifyOtpLoginOrReset(params: {
    phone: string;
    otp: string;
    purpose: 'LOGIN' | 'RECOVERY';
    newPassword?: string;
    role?: ClientRoleSlug;
  }) {
    const normalizedPhone = normalizeIndianPhone(params.phone);
    const challenge = await OtpChallengeModel.findOne({
      phone: normalizedPhone,
      purpose: params.purpose,
      consumedAt: { $exists: false },
    }).sort({ createdAt: -1 });

    if (!challenge) {
      throw new BadRequestError('No active OTP challenge found. Request a new code.');
    }
    if (challenge.expiresAt.getTime() < Date.now()) {
      throw new BadRequestError('OTP has expired. Request a new code.');
    }
    if (challenge.attempts >= 5) {
      throw new ForbiddenError('Maximum OTP verification attempts exceeded.');
    }

    const expectedHash = hashOtpCode(params.otp, normalizedPhone);
    if (challenge.codeHash !== expectedHash) {
      challenge.attempts += 1;
      await challenge.save();
      throw new UnauthorizedError('Invalid OTP code');
    }

    challenge.consumedAt = new Date();
    await challenge.save();

    const user = await UserModel.findOne({ phone: normalizedPhone });
    if (!user) {
      throw new NotFoundError('User account not found');
    }

    if (params.purpose === 'RECOVERY') {
      if (!params.newPassword || params.newPassword.length < 8) {
        throw new BadRequestError('New password must be at least 8 characters');
      }
      user.passwordHash = await bcrypt.hash(params.newPassword, 10);
      await user.save();
    }

    const activeRole = params.role
      ? CLIENT_SLUG_TO_ROLE_ENUM[params.role]
      : user.primaryRole;
    const roleExists = await UserRoleAssignmentModel.exists({
      userId: user._id,
      role: activeRole,
      isActive: true,
    });
    if (!roleExists && activeRole !== user.primaryRole) {
      throw new ForbiddenError('Account does not hold requested role');
    }

    const token = issueAppAccessToken({
      userId: String(user._id),
      phone: user.phone,
      activeRole,
    });
    return buildHydratedSessionPayload(String(user._id), activeRole, token);
  },

  async getSessionSummary(userId: string, activeRole: RoleType, token: string) {
    return buildHydratedSessionPayload(userId, activeRole, token);
  },
};
