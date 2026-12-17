import { Schema, model, type Document, type Types } from 'mongoose';
import {
  ROLE_TYPES,
  type AccountStatus,
  type ApprovalStatus,
  type RoleType,
} from '@/constants/domainRules';

export interface UserDocument extends Document {
  _id: Types.ObjectId;
  phone: string;
  email?: string;
  passwordHash?: string;
  supabaseAuthId?: string;
  primaryRole: RoleType;
  accountStatus: AccountStatus;
  phoneVerified?: boolean;
  emailVerified?: boolean;
  lastLoginAt?: Date;
  deletedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<UserDocument>(
  {
    phone: { type: String, required: true, unique: true, trim: true },
    email: { type: String, trim: true, lowercase: true, index: true },
    passwordHash: { type: String },
    supabaseAuthId: { type: String, index: true },
    primaryRole: { type: String, enum: ROLE_TYPES, default: 'CUSTOMER' },
    accountStatus: {
      type: String,
      enum: ['ACTIVE', 'PENDING_VERIFICATION', 'SUSPENDED', 'BLOCKED'],
      default: 'ACTIVE',
    },
    phoneVerified: { type: Boolean, default: false },
    emailVerified: { type: Boolean, default: false },
    lastLoginAt: { type: Date },
    deletedAt: { type: Date },
  },
  { timestamps: true }
);

userSchema.index({ primaryRole: 1, accountStatus: 1 });

export interface UserRoleAssignmentDocument extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  role: RoleType;
  isActive: boolean;
  createdAt: Date;
}

const userRoleAssignmentSchema = new Schema<UserRoleAssignmentDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    role: { type: String, enum: ROLE_TYPES, required: true },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);
userRoleAssignmentSchema.index({ userId: 1, role: 1 }, { unique: true });

export interface UserProfileDocument extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  firstName?: string;
  lastName?: string;
  fullName: string;
  initials: string;
  avatarUrl?: string;
  avatarPublicId?: string;
  pushEnabled: boolean;
  emailEnabled: boolean;
  smsEnabled: boolean;
  whatsappEnabled: boolean;
}

const userProfileSchema = new Schema<UserProfileDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    firstName: { type: String, trim: true },
    lastName: { type: String, trim: true },
    fullName: { type: String, required: true, trim: true },
    initials: { type: String, required: true, trim: true },
    avatarUrl: { type: String },
    avatarPublicId: { type: String },
    pushEnabled: { type: Boolean, default: true },
    emailEnabled: { type: Boolean, default: true },
    smsEnabled: { type: Boolean, default: true },
    whatsappEnabled: { type: Boolean, default: false },
  },
  { timestamps: true }
);

export interface CustomerDocument extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  zone: string;
  ordersCount: number;
  totalSpent: number;
  status: AccountStatus;
}

const customerSchema = new Schema<CustomerDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    zone: { type: String, default: 'Indiranagar' },
    ordersCount: { type: Number, default: 0 },
    totalSpent: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ['ACTIVE', 'PENDING_VERIFICATION', 'SUSPENDED', 'BLOCKED'],
      default: 'ACTIVE',
    },
  },
  { timestamps: true }
);

export interface AddressDocument extends Document {
  _id: Types.ObjectId;
  customerId: Types.ObjectId;
  buildingId?: Types.ObjectId;
  flatId?: Types.ObjectId;
  label: string;
  name: string;
  phoneNumber: string;
  buildingName: string;
  flatNumber: string;
  street: string;
  area: string;
  city: string;
  state: string;
  pinCode: string;
  latitude?: number;
  longitude?: number;
  deliveryInstructions?: string;
  isDefault: boolean;
  deletedAt?: Date;
}

const addressSchema = new Schema<AddressDocument>(
  {
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true, index: true },
    buildingId: { type: Schema.Types.ObjectId, ref: 'Building' },
    flatId: { type: Schema.Types.ObjectId, ref: 'Flat' },
    label: { type: String, default: 'Home' },
    name: { type: String, required: true },
    phoneNumber: { type: String, required: true },
    buildingName: { type: String, required: true },
    flatNumber: { type: String, required: true },
    street: { type: String, required: true },
    area: { type: String, required: true },
    city: { type: String, required: true },
    state: { type: String, default: 'Karnataka' },
    pinCode: { type: String, required: true },
    latitude: { type: Number },
    longitude: { type: Number },
    deliveryInstructions: { type: String },
    isDefault: { type: Boolean, default: false },
    deletedAt: { type: Date },
  },
  { timestamps: true }
);

export interface VendorDocument extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  ownerName: string;
  panNumber?: string;
  accountHolderName?: string;
  bankName?: string;
  ifscCode?: string;
  branchName?: string;
  accountType?: 'SAVINGS' | 'CURRENT';
  bankVerificationStatus: 'NOT_ADDED' | 'PENDING_VERIFICATION' | 'VERIFIED' | 'VERIFICATION_FAILED' | 'CHANGE_REQUESTED';
  bankAccountMasked: string;
  availableBalance: number;
  pendingSettlement: number;
  balanceDue: number;
  totalRevenue: number;
  approvalStatus: ApprovalStatus;
  approvedAt?: Date;
  approvedById?: Types.ObjectId;
}

const vendorSchema = new Schema<VendorDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    ownerName: { type: String, required: true },
    panNumber: { type: String },
    accountHolderName: { type: String },
    bankName: { type: String },
    ifscCode: { type: String },
    branchName: { type: String },
    accountType: { type: String, enum: ['SAVINGS', 'CURRENT'], default: 'SAVINGS' },
    bankVerificationStatus: {
      type: String,
      enum: ['NOT_ADDED', 'PENDING_VERIFICATION', 'VERIFIED', 'VERIFICATION_FAILED', 'CHANGE_REQUESTED'],
      default: 'VERIFIED',
    },
    bankAccountMasked: { type: String, default: 'HDFC ••4821' },
    availableBalance: { type: Number, default: 0 },
    pendingSettlement: { type: Number, default: 0 },
    balanceDue: { type: Number, default: 0 },
    totalRevenue: { type: Number, default: 0 },
    approvalStatus: {
      type: String,
      enum: ['PENDING', 'APPROVED', 'REJECTED', 'DOCS_REQUESTED'],
      default: 'PENDING',
    },
    approvedAt: { type: Date },
    approvedById: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

export interface DeliveryPartnerEntity extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  partnerCode: string;
  vehicleType: string;
  vehicleNumber?: string;
  zone: string;
  isOnline: boolean;
  isAvailable: boolean;
  maxActiveCapacity: number;
  currentLat?: number;
  currentLng?: number;
  lastLocationAt?: Date;
  rating: number;
  completedTrips: number;
  todayDeliveries: number;
  todayEarnings: number;
  availableBalance: number;
  bankAccountMasked: string;
  verificationStatus: ApprovalStatus;
  approvedAt?: Date;
}

const deliveryPartnerSchema = new Schema<DeliveryPartnerEntity>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    partnerCode: { type: String, required: true, unique: true },
    vehicleType: { type: String, default: 'Two-Wheeler' },
    vehicleNumber: { type: String },
    zone: { type: String, default: 'Indiranagar' },
    isOnline: { type: Boolean, default: false },
    isAvailable: { type: Boolean, default: true },
    maxActiveCapacity: { type: Number, default: 3 },
    currentLat: { type: Number },
    currentLng: { type: Number },
    lastLocationAt: { type: Date },
    rating: { type: Number, default: 4.9 },
    completedTrips: { type: Number, default: 0 },
    todayDeliveries: { type: Number, default: 0 },
    todayEarnings: { type: Number, default: 0 },
    availableBalance: { type: Number, default: 0 },
    bankAccountMasked: { type: String, default: 'SBI ••7104' },
    verificationStatus: {
      type: String,
      enum: ['PENDING', 'APPROVED', 'REJECTED', 'DOCS_REQUESTED'],
      default: 'PENDING',
    },
    approvedAt: { type: Date },
  },
  { timestamps: true }
);

deliveryPartnerSchema.index({ verificationStatus: 1, isOnline: 1, isAvailable: 1 });

export interface DeliveryPartnerDocRecord extends Document {
  _id: Types.ObjectId;
  partnerId: Types.ObjectId;
  documentType: string;
  referenceNumber: string;
  privateAssetKey: string;
  status: ApprovalStatus;
  reviewNote?: string;
}

const deliveryPartnerDocumentSchema = new Schema<DeliveryPartnerDocRecord>(
  {
    partnerId: { type: Schema.Types.ObjectId, ref: 'DeliveryPartner', required: true, index: true },
    documentType: { type: String, required: true },
    referenceNumber: { type: String, required: true },
    privateAssetKey: { type: String, required: true },
    status: {
      type: String,
      enum: ['PENDING', 'APPROVED', 'REJECTED', 'DOCS_REQUESTED'],
      default: 'PENDING',
    },
    reviewNote: { type: String },
  },
  { timestamps: true }
);

export interface BuildingAdminDocument extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  buildingId: Types.ObjectId;
  designation?: string;
  isPrimary: boolean;
}

const buildingAdminSchema = new Schema<BuildingAdminDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    buildingId: { type: Schema.Types.ObjectId, ref: 'Building', required: true },
    designation: { type: String, default: 'Society Secretary', trim: true },
    isPrimary: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export interface AdminDocument extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  department: string;
  twoFactorEnabled: boolean;
}

const adminSchema = new Schema<AdminDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    department: { type: String, default: 'Central Operations Control' },
    twoFactorEnabled: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export interface AuditLogDocument extends Document {
  _id: Types.ObjectId;
  actorUserId: Types.ObjectId;
  actorRole: RoleType;
  action: string;
  resourceType: string;
  resourceId: string;
  details?: Record<string, unknown>;
  ipAddress?: string;
  createdAt: Date;
}

const auditLogSchema = new Schema<AuditLogDocument>(
  {
    actorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    actorRole: { type: String, enum: ROLE_TYPES, required: true },
    action: { type: String, required: true },
    resourceType: { type: String, required: true },
    resourceId: { type: String, required: true },
    details: { type: Schema.Types.Mixed },
    ipAddress: { type: String },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);
auditLogSchema.index({ resourceType: 1, resourceId: 1 });

export const UserModel = model<UserDocument>('User', userSchema);
export const UserRoleAssignmentModel = model<UserRoleAssignmentDocument>(
  'UserRoleAssignment',
  userRoleAssignmentSchema
);
export const UserProfileModel = model<UserProfileDocument>('UserProfile', userProfileSchema);
export const CustomerModel = model<CustomerDocument>('Customer', customerSchema);
export const AddressModel = model<AddressDocument>('Address', addressSchema);
export const VendorModel = model<VendorDocument>('Vendor', vendorSchema);
export const DeliveryPartnerModel = model<DeliveryPartnerEntity>(
  'DeliveryPartner',
  deliveryPartnerSchema
);
export const DeliveryPartnerDocumentModel = model<DeliveryPartnerDocRecord>(
  'DeliveryPartnerDocument',
  deliveryPartnerDocumentSchema
);
export const BuildingAdminModel = model<BuildingAdminDocument>(
  'BuildingAdmin',
  buildingAdminSchema
);
export const AdminModel = model<AdminDocument>('Admin', adminSchema);
export const AuditLogModel = model<AuditLogDocument>('AuditLog', auditLogSchema);
