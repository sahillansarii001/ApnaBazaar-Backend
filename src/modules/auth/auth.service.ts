import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { Schema, model, models, type Document, type Types } from 'mongoose';
import { env, integrationFlags } from '@/config/env';
import {
  CLIENT_SLUG_TO_ROLE_ENUM,
  ROLE_ENUM_TO_CLIENT_SLUG,
  type ApprovalStatus,
  type ClientRoleSlug,
  type RoleType,
} from '@/constants/domainRules';
import { uploadAssetBuffer } from '@/integrations/cloudinary/cloudinaryAdapter';
import { verifyDigiLockerAadhaarToken } from '@/integrations/digilocker/digilockerAdapter';
import { geocodeAddress } from '@/integrations/maps/googleMapsAdapter';
import {
  dispatchEmailNotification,
  dispatchWhatsAppOtp,
} from '@/integrations/messaging/notificationChannelsAdapter';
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
  DeliveryPartnerDocumentModel,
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
  phone?: string;
  email?: string;
  purpose: 'LOGIN' | 'RECOVERY' | 'SIGNUP_PHONE' | 'SIGNUP_EMAIL';
  codeHash: string;
  expiresAt: Date;
  attempts: number;
  consumedAt?: Date;
}

const otpChallengeSchema = new Schema<OtpChallengeDoc>(
  {
    phone: { type: String, index: true },
    email: { type: String, trim: true, lowercase: true, index: true },
    purpose: {
      type: String,
      enum: ['LOGIN', 'RECOVERY', 'SIGNUP_PHONE', 'SIGNUP_EMAIL'],
      required: true,
    },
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
  approvalStatus?: ApprovalStatus;
  fullName: string;
  firstName?: string;
  lastName?: string;
  phone: string;
  email?: string | null;
  buildingName: string;
  flatLabel: string;
  addressLine: string;
  zone?: string;
  shopName?: string;
  vehicleType?: string;
  vehicleNumber?: string;
  designation?: string;
  hasSavedAddress?: boolean;
  token: string;
}

export interface SignupAddressInput {
  label: string;
  flatNumber?: string;
  buildingName?: string;
  street: string;
  area: string;
  city: string;
  state?: string;
  pinCode: string;
  latitude?: number;
  longitude?: number;
  deliveryInstructions?: string;
}

function hashOtpCode(code: string, target: string): string {
  return crypto.createHash('sha256').update(`${target.trim().toLowerCase()}:${code}`).digest('hex');
}

function extractCoordinatesFromMapUrl(
  mapLink?: string
): { latitude: number; longitude: number } | null {
  if (!mapLink) return null;
  const decoded = decodeURIComponent(mapLink);
  const coordMatch = decoded.match(
    /(?:@|[?&](?:q|query|ll)=|!3d)(-?\d{1,2}\.\d+)(?:,|!4d)(-?\d{1,3}\.\d+)/
  );
  if (!coordMatch) return null;
  const latitude = Number(coordMatch[1]);
  const longitude = Number(coordMatch[2]);
  if (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  ) {
    return { latitude, longitude };
  }
  return null;
}

async function resolveOptionalUploadedImageUrl(
  rawImage: string | undefined,
  folder: 'shops' | 'buildings',
  filePrefix: string
): Promise<string | undefined> {
  const trimmed = rawImage?.trim();
  if (!trimmed) return undefined;

  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }

  const dataUrlMatch = trimmed.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,(.+)$/i);
  if (!dataUrlMatch) {
    return undefined;
  }

  const mimeType = dataUrlMatch[1].toLowerCase();
  const base64Payload = dataUrlMatch[2];
  const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
  const buffer = Buffer.from(base64Payload, 'base64');

  if (integrationFlags.cloudinaryConfigured && env.NODE_ENV !== 'test') {
    const uploaded = await uploadAssetBuffer({
      buffer,
      folder,
      isPrivate: false,
      originalFilename: `${filePrefix.toLowerCase()}.${ext}`,
    });
    if (uploaded.publicUrl) {
      return uploaded.publicUrl;
    }
  }

  return trimmed;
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
  let zone: string | undefined;
  let shopName: string | undefined;
  let vehicleType: string | undefined;
  let vehicleNumber: string | undefined;
  let designation: string | undefined;
  let hasSavedAddress = true;
  let approvalStatus: ApprovalStatus | undefined;

  if (activeRole === 'CUSTOMER' && customer) {
    const defaultAddress = await AddressModel.findOne({
      customerId: customer._id,
      deletedAt: { $exists: false },
    })
      .sort({ isDefault: -1, createdAt: 1 })
      .lean();
    hasSavedAddress = Boolean(defaultAddress);
    buildingName = defaultAddress?.buildingName ?? 'Add Delivery Address';
    flatLabel = defaultAddress
      ? `${defaultAddress.flatNumber}, ${defaultAddress.area}, ${defaultAddress.city}`
      : 'Tap to add flat & building before checkout';
    addressLine = defaultAddress?.street ?? 'Bengaluru Delivery Zone';
    zone = customer.zone;
  } else if (activeRole === 'VENDOR' && vendor) {
    const shop = await ShopModel.findOne({ vendorId: vendor._id }).lean();
    approvalStatus = shop?.isSuspended
      ? 'REJECTED'
      : (shop?.approvalStatus ?? vendor.approvalStatus);
    buildingName = shop?.addressLine ?? 'Indiranagar, Bengaluru';
    flatLabel = shop?.area ?? 'Indiranagar';
    addressLine = shop?.addressLine ?? 'Local Kirana Shop';
    shopName = shop?.name;
    zone = shop?.area;
  } else if (activeRole === 'DELIVERY_PARTNER' && partner) {
    approvalStatus = partner.verificationStatus;
    buildingName = partner.zone;
    flatLabel = `Partner ID • ${partner.partnerCode}`;
    addressLine = partner.zone;
    zone = partner.zone;
    vehicleType = partner.vehicleType;
    vehicleNumber = partner.vehicleNumber;
  } else if (activeRole === 'BUILDING_ADMIN' && buildingAdmin) {
    const building = await BuildingModel.findById(buildingAdmin.buildingId).lean();
    buildingName = building?.societyFullName ?? 'Green Heights Society';
    flatLabel = building?.area ?? 'Indiranagar';
    addressLine = building?.addressLine ?? '100 Feet Road, Indiranagar';
    designation = buildingAdmin.designation;
  }

  const nameTokens = (profile?.fullName ?? 'Apna Bazaar User').trim().split(/\s+/);
  return {
    id: String(user._id),
    role: ROLE_ENUM_TO_CLIENT_SLUG[activeRole],
    ...(approvalStatus ? { approvalStatus } : {}),
    fullName: profile?.fullName ?? 'Apna Bazaar User',
    firstName: profile?.firstName ?? nameTokens[0],
    lastName: profile?.lastName ?? (nameTokens.length > 1 ? nameTokens.slice(1).join(' ') : ''),
    phone: user.phone,
    email: user.email,
    buildingName,
    flatLabel,
    addressLine,
    ...(zone ? { zone } : {}),
    ...(shopName ? { shopName } : {}),
    ...(vehicleType ? { vehicleType } : {}),
    ...(vehicleNumber !== undefined ? { vehicleNumber } : {}),
    ...(designation ? { designation } : {}),
    hasSavedAddress,
    token,
  };
}

export const authService = {
  async requestSignupOtps(params: {
    phone: string;
    email: string;
    firstName?: string;
  }) {
    const normalizedPhone = normalizeIndianPhone(params.phone);
    const normalizedEmail = params.email.trim().toLowerCase();

    const [phoneTaken, emailTaken] = await Promise.all([
      UserModel.findOne({ phone: normalizedPhone, deletedAt: { $exists: false } }).lean(),
      UserModel.findOne({ email: normalizedEmail, deletedAt: { $exists: false } }).lean(),
    ]);
    if (phoneTaken) {
      throw new ConflictError('An account with this mobile number already exists');
    }
    if (emailTaken) {
      throw new ConflictError('An account with this email already exists');
    }

    const phoneVerificationRequired = env.REQUIRE_PHONE_SIGNUP_OTP;
    const emailOtp = String(crypto.randomInt(100000, 999999));
    const phoneOtp = phoneVerificationRequired
      ? String(crypto.randomInt(100000, 999999))
      : undefined;
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    const challengesToCreate = [
      {
        email: normalizedEmail,
        purpose: 'SIGNUP_EMAIL',
        codeHash: hashOtpCode(emailOtp, normalizedEmail),
        expiresAt,
      },
      ...(phoneOtp
        ? [
            {
              phone: normalizedPhone,
              purpose: 'SIGNUP_PHONE',
              codeHash: hashOtpCode(phoneOtp, normalizedPhone),
              expiresAt,
            },
          ]
        : []),
    ];
    await OtpChallengeModel.create(challengesToCreate);

    const greetingName = params.firstName?.trim() || 'Shopper';
    const [whatsappResult, emailResult] = await Promise.all([
      phoneOtp
        ? dispatchWhatsAppOtp({
            toPhone: normalizedPhone,
            otpCode: phoneOtp,
            recipientName: greetingName,
            validMinutes: 10,
          })
        : Promise.resolve({ delivered: false }),
      dispatchEmailNotification({
        toEmail: normalizedEmail,
        subject: 'Verify your Apna बाजार account (Email OTP)',
        textBody: `Hi ${greetingName},\n\nYour Apna बाजार Email verification OTP is ${emailOtp}. It expires in 10 minutes.\n\nHar Zaroorat Ka Ek Bazaar.`,
      }),
    ]);

    const isNonProd = env.NODE_ENV !== 'production';
    return {
      phone: normalizedPhone,
      email: normalizedEmail,
      expiresInSeconds: 600,
      phoneVerificationRequired,
      whatsappDispatched: whatsappResult.delivered,
      emailDispatched: emailResult.delivered,
      ...(isNonProd
        ? {
            devOtpHints: {
              ...(phoneOtp && !whatsappResult.delivered ? { phoneOtp } : {}),
              ...(!emailResult.delivered ? { emailOtp } : {}),
            },
          }
        : {}),
    };
  },

  async verifySignupOtps(params: {
    phone: string;
    email: string;
    phoneOtp?: string;
    emailOtp: string;
  }) {
    const normalizedPhone = normalizeIndianPhone(params.phone);
    const normalizedEmail = params.email.trim().toLowerCase();
    const phoneVerificationRequired = env.REQUIRE_PHONE_SIGNUP_OTP;

    const [phoneChallenge, emailChallenge] = await Promise.all([
      phoneVerificationRequired
        ? OtpChallengeModel.findOne({
            phone: normalizedPhone,
            purpose: 'SIGNUP_PHONE',
            consumedAt: { $exists: false },
          }).sort({ createdAt: -1 })
        : Promise.resolve(null),
      OtpChallengeModel.findOne({
        email: normalizedEmail,
        purpose: 'SIGNUP_EMAIL',
        consumedAt: { $exists: false },
      }).sort({ createdAt: -1 }),
    ]);

    if (phoneVerificationRequired && !phoneChallenge) {
      throw new BadRequestError('No active mobile OTP found. Request a new OTP.');
    }
    if (!emailChallenge) {
      throw new BadRequestError('No active email OTP found. Request a new OTP.');
    }
    if (phoneChallenge && phoneChallenge.expiresAt.getTime() < Date.now()) {
      throw new BadRequestError('Mobile OTP has expired. Request a new OTP.');
    }
    if (emailChallenge.expiresAt.getTime() < Date.now()) {
      throw new BadRequestError('Email OTP has expired. Request a new OTP.');
    }
    if ((phoneChallenge && phoneChallenge.attempts >= 5) || emailChallenge.attempts >= 5) {
      throw new ForbiddenError('Maximum OTP verification attempts exceeded.');
    }

    if (phoneChallenge) {
      const providedPhoneOtp = params.phoneOtp?.trim() ?? '';
      const phoneMatches =
        providedPhoneOtp.length === 6 &&
        phoneChallenge.codeHash === hashOtpCode(providedPhoneOtp, normalizedPhone);
      if (!phoneMatches) {
        phoneChallenge.attempts += 1;
        await phoneChallenge.save();
        throw new UnauthorizedError('Invalid mobile number OTP code');
      }
    }

    const emailMatches =
      emailChallenge.codeHash === hashOtpCode(params.emailOtp.trim(), normalizedEmail);

    if (!emailMatches) {
      emailChallenge.attempts += 1;
      await emailChallenge.save();
      throw new UnauthorizedError('Invalid email OTP code');
    }

    const now = new Date();
    emailChallenge.consumedAt = now;
    if (phoneChallenge) {
      phoneChallenge.consumedAt = now;
    }
    await Promise.all([
      emailChallenge.save(),
      ...(phoneChallenge ? [phoneChallenge.save()] : []),
    ]);

    const registrationVerificationToken = jwt.sign(
      {
        sub: 'signup-otp',
        purpose: 'SIGNUP_VERIFIED',
        phone: normalizedPhone,
        email: normalizedEmail,
        phoneVerified: phoneVerificationRequired,
        emailVerified: true,
      },
      env.JWT_SECRET,
      {
        expiresIn: '20m',
        issuer: 'apnabazaar-api',
      }
    );

    return {
      verified: true,
      phoneVerified: phoneVerificationRequired,
      emailVerified: true,
      registrationVerificationToken,
    };
  },

  async registerAccount(params: {
    firstName?: string;
    lastName?: string;
    fullName?: string;
    phone: string;
    email?: string;
    password: string;
    role: 'customer' | 'vendor' | 'delivery' | 'building-admin';
    registrationVerificationToken?: string;
    address?: SignupAddressInput;
    shopName?: string;
    mapLink?: string;
    shopImage?: string;
    digiLockerVerificationToken?: string;
    designation?: string;
    societyFullName?: string;
    totalFloors?: number;
    totalFlats?: number;
    buildingImage?: string;
    buildingName?: string;
    flatNumber?: string;
  }): Promise<ClientUserSessionPayload> {
    const normalizedPhone = normalizeIndianPhone(params.phone);
    const normalizedEmail = params.email?.trim().toLowerCase();

    const rawFirst = params.firstName?.trim() ?? '';
    const rawLast = params.lastName?.trim() ?? '';
    const rawFull = params.fullName?.trim() ?? '';
    const resolvedFullName = [rawFirst, rawLast].filter(Boolean).join(' ').trim() || rawFull;
    const splitFull = resolvedFullName.split(/\s+/).filter(Boolean);
    const resolvedFirstName = rawFirst || splitFull[0] || 'Apna';
    const resolvedLastName =
      rawLast || (splitFull.length > 1 ? splitFull.slice(1).join(' ') : '');

    if (resolvedFullName.length < 2) {
      throw new BadRequestError('First and last name are required');
    }

    let phoneVerified = false;
    let emailVerified = false;
    if (params.registrationVerificationToken) {
      try {
        const claims = jwt.verify(params.registrationVerificationToken, env.JWT_SECRET, {
          issuer: 'apnabazaar-api',
        }) as jwt.JwtPayload;
        if (
          claims.purpose !== 'SIGNUP_VERIFIED' ||
          claims.phone !== normalizedPhone ||
          (normalizedEmail && claims.email !== normalizedEmail)
        ) {
          throw new UnauthorizedError('OTP verification does not match phone or email');
        }
        phoneVerified = Boolean(claims.phoneVerified);
        emailVerified = Boolean(claims.emailVerified);
      } catch (err) {
        if (err instanceof UnauthorizedError) throw err;
        throw new UnauthorizedError('OTP verification expired. Please verify your OTPs again.');
      }
    }

    const existing = await UserModel.findOne({ phone: normalizedPhone }).lean();
    if (existing) {
      throw new ConflictError('An account with this mobile number already exists');
    }

    if (normalizedEmail) {
      const emailTaken = await UserModel.findOne({
        email: normalizedEmail,
      }).lean();
      if (emailTaken) {
        throw new ConflictError('An account with this email already exists');
      }
    }

    const mappedRole = CLIENT_SLUG_TO_ROLE_ENUM[params.role];
    const passwordHash = await bcrypt.hash(params.password, 10);
    const supabaseAuthId = await syncUserWithSupabaseAuth({
      phone: normalizedPhone,
      email: normalizedEmail,
      password: params.password,
      fullName: resolvedFullName,
    });

    const user = await UserModel.create({
      phone: normalizedPhone,
      email: normalizedEmail,
      passwordHash,
      supabaseAuthId: supabaseAuthId ?? undefined,
      primaryRole: mappedRole,
      accountStatus: 'ACTIVE',
      phoneVerified,
      emailVerified,
      lastLoginAt: new Date(),
    });

    await UserRoleAssignmentModel.create({
      userId: user._id,
      role: mappedRole,
      isActive: true,
    });

    await UserProfileModel.create({
      userId: user._id,
      firstName: resolvedFirstName,
      lastName: resolvedLastName || undefined,
      fullName: resolvedFullName,
      initials: extractInitials(resolvedFullName),
    });

    if (mappedRole === 'CUSTOMER') {
      const customer = await CustomerModel.create({ userId: user._id });

      if (params.address) {
        const addr = params.address;
        const matchingBuilding = addr.buildingName
          ? await BuildingModel.findOne({
              name: { $regex: addr.buildingName.trim(), $options: 'i' },
            }).lean()
          : null;

        let latitude = addr.latitude;
        let longitude = addr.longitude;
        if (latitude === undefined || longitude === undefined) {
          const geo = await geocodeAddress(
            `${addr.street}, ${addr.area}, ${addr.city} ${addr.pinCode}`
          );
          latitude = geo.latitude;
          longitude = geo.longitude;
        }

        await AddressModel.create({
          customerId: customer._id,
          buildingId: matchingBuilding?._id,
          label: addr.label.trim() || 'Home',
          name: resolvedFullName,
          phoneNumber: normalizedPhone,
          buildingName: addr.buildingName?.trim() || 'Green Park Residency',
          flatNumber: addr.flatNumber?.trim() || 'Flat 101',
          street: addr.street.trim(),
          area: addr.area.trim(),
          city: addr.city.trim(),
          state: addr.state?.trim() || 'Karnataka',
          pinCode: addr.pinCode.trim(),
          latitude,
          longitude,
          deliveryInstructions: addr.deliveryInstructions?.trim() || undefined,
          isDefault: true,
        });
      } else if (params.buildingName || params.flatNumber) {
        const matchingBuilding = params.buildingName
          ? await BuildingModel.findOne({
              name: { $regex: params.buildingName.trim(), $options: 'i' },
            }).lean()
          : null;

        await AddressModel.create({
          customerId: customer._id,
          buildingId: matchingBuilding?._id,
          label: 'Home',
          name: resolvedFullName,
          phoneNumber: normalizedPhone,
          buildingName: params.buildingName?.trim() || 'Green Park Residency',
          flatNumber: params.flatNumber?.trim() || 'Flat 101',
          street: matchingBuilding?.addressLine ?? 'Indiranagar, Bengaluru',
          area: matchingBuilding?.area ?? 'Indiranagar',
          city: 'Bengaluru',
          pinCode: '560038',
          isDefault: true,
        });
      }
    } else if (mappedRole === 'VENDOR') {
      const vendor = await VendorModel.create({
        userId: user._id,
        ownerName: resolvedFullName,
        approvalStatus: 'PENDING',
      });

      const shopCode = `APP-VND-${Math.floor(1000 + Math.random() * 8999)}`;
      const addr = params.address;
      const resolvedShopName =
        params.shopName?.trim() ||
        params.buildingName?.trim() ||
        `${resolvedFullName} Grocery`;
      const formattedAddressLine = addr
        ? [addr.flatNumber, addr.buildingName, addr.street].filter(Boolean).join(', ')
        : 'Bengaluru';
      const resolvedArea = addr?.area?.trim() || 'Indiranagar';
      const resolvedCity = addr?.city?.trim() || 'Bengaluru';
      const resolvedState = addr?.state?.trim() || 'Karnataka';
      const resolvedPinCode = addr?.pinCode?.trim() || '560038';
      const mapCoords = extractCoordinatesFromMapUrl(params.mapLink);

      let latitude = addr?.latitude ?? mapCoords?.latitude;
      let longitude = addr?.longitude ?? mapCoords?.longitude;
      if ((latitude === undefined || longitude === undefined) && addr) {
        const geo = await geocodeAddress(
          `${addr.street}, ${resolvedArea}, ${resolvedCity} ${resolvedPinCode}`
        );
        latitude = geo.latitude;
        longitude = geo.longitude;
      }

      const coverUrl = await resolveOptionalUploadedImageUrl(
        params.shopImage,
        'shops',
        shopCode
      );

      await ShopModel.create({
        vendorId: vendor._id,
        code: shopCode,
        name: resolvedShopName,
        addressLine: formattedAddressLine,
        area: resolvedArea,
        city: resolvedCity,
        state: resolvedState,
        pinCode: resolvedPinCode,
        ...(latitude !== undefined ? { latitude } : {}),
        ...(longitude !== undefined ? { longitude } : {}),
        ...(params.mapLink?.trim() ? { mapLink: params.mapLink.trim() } : {}),
        ...(coverUrl ? { coverUrl } : {}),
        approvalStatus: 'PENDING',
        isOpen: false,
      });
    } else if (mappedRole === 'DELIVERY_PARTNER') {
      const verifiedAadhaar = params.digiLockerVerificationToken
        ? verifyDigiLockerAadhaarToken(params.digiLockerVerificationToken)
        : null;

      const partner = await DeliveryPartnerModel.create({
        userId: user._id,
        partnerCode: `DEL-${Math.floor(500 + Math.random() * 499)}`,
        zone: params.buildingName?.trim() || 'Indiranagar Zone',
        verificationStatus: 'PENDING',
        isOnline: false,
      });

      if (verifiedAadhaar) {
        await DeliveryPartnerDocumentModel.create({
          partnerId: partner._id,
          documentType: 'Aadhaar (DigiLocker eKYC)',
          referenceNumber: verifiedAadhaar.maskedAadhaar,
          privateAssetKey: `digilocker://${verifiedAadhaar.digiLockerRefId}`,
          status: 'APPROVED',
        });
      }
    } else if (mappedRole === 'BUILDING_ADMIN') {
      const buildingCode = `BLD-${Math.floor(1000 + Math.random() * 8999)}`;
      const addr = params.address;
      const resolvedBuildingName =
        params.buildingName?.trim() ||
        addr?.buildingName?.trim() ||
        'New Society';
      const resolvedSocietyName =
        params.societyFullName?.trim() || resolvedBuildingName;
      const formattedAddressLine = addr
        ? [addr.street, addr.area, addr.city, addr.pinCode].filter(Boolean).join(', ')
        : 'Bengaluru';
      const resolvedArea = addr?.area?.trim() || 'Indiranagar';
      const resolvedCity = addr?.city?.trim() || 'Bengaluru';
      const resolvedState = addr?.state?.trim() || 'Karnataka';
      const resolvedPinCode = addr?.pinCode?.trim() || '560038';

      let latitude = addr?.latitude;
      let longitude = addr?.longitude;
      if ((latitude === undefined || longitude === undefined) && addr) {
        const geo = await geocodeAddress(
          `${addr.street}, ${resolvedArea}, ${resolvedCity} ${resolvedPinCode}`
        );
        latitude = geo.latitude;
        longitude = geo.longitude;
      }

      const uploadedBuildingImageUrl = await resolveOptionalUploadedImageUrl(
        params.buildingImage,
        'buildings',
        buildingCode
      );

      const newBuilding = await BuildingModel.create({
        code: buildingCode,
        name: resolvedBuildingName,
        societyFullName: resolvedSocietyName,
        addressLine: formattedAddressLine,
        area: resolvedArea,
        city: resolvedCity,
        state: resolvedState,
        pinCode: resolvedPinCode,
        ...(latitude !== undefined ? { latitude } : {}),
        ...(longitude !== undefined ? { longitude } : {}),
        ...(params.totalFloors !== undefined ? { totalFloors: params.totalFloors } : {}),
        ...(params.totalFlats !== undefined ? { totalFlats: params.totalFlats } : {}),
        ...(uploadedBuildingImageUrl ? { imageUrl: uploadedBuildingImageUrl } : {}),
        approvalStatus: 'PENDING',
      });
      await BuildingAdminModel.create({
        userId: user._id,
        buildingId: newBuilding._id,
        designation: params.designation?.trim() || 'Society Secretary',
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

    const [whatsappResult, emailResult] = await Promise.all([
      dispatchWhatsAppOtp({
        toPhone: normalizedPhone,
        otpCode: numericOtp,
        validMinutes: 5,
      }),
      dispatchEmailNotification({
        toEmail: user.email,
        subject: 'Your Apna Bazaar Verification Code',
        textBody: `Your Apna Bazaar verification code is ${numericOtp}. Valid for 5 minutes.`,
      }),
    ]);

    return {
      phone: normalizedPhone,
      purpose: params.purpose,
      expiresInSeconds: 300,
      whatsappDispatched: whatsappResult.delivered,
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
