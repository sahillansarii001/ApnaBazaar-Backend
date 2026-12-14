import { Schema, model, type Document, type Types } from 'mongoose';
import type {
  AssignmentStatus,
  QRPurpose,
  QRVerificationResult,
  SettlementStatus,
  StopType,
} from '@/constants/domainRules';

export interface DeliveryAssignmentDocument extends Document {
  _id: Types.ObjectId;
  orderId: Types.ObjectId;
  partnerId?: Types.ObjectId;
  buildingId?: Types.ObjectId;
  orderNumber: string;
  tagLabel: string;
  packageSummary: string;
  estMinutes: number;
  payoutAmount: number;
  totalDistanceKm: number;
  dropTitle: string;
  dropAddressLine: string;
  dropCustomerName: string;
  dropCustomerPhone: string;
  dropNote?: string;
  dropLat: number;
  dropLng: number;
  paymentLabel: string;
  status: AssignmentStatus;
  acceptedAt?: Date;
  completedAt?: Date;
}

const deliveryAssignmentSchema = new Schema<DeliveryAssignmentDocument>(
  {
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
    partnerId: { type: Schema.Types.ObjectId, ref: 'DeliveryPartner', index: true },
    buildingId: { type: Schema.Types.ObjectId, ref: 'Building' },
    orderNumber: { type: String, required: true },
    tagLabel: { type: String, required: true },
    packageSummary: { type: String, required: true },
    estMinutes: { type: Number, default: 15 },
    payoutAmount: { type: Number, required: true },
    totalDistanceKm: { type: Number, default: 2.0 },
    dropTitle: { type: String, required: true },
    dropAddressLine: { type: String, required: true },
    dropCustomerName: { type: String, required: true },
    dropCustomerPhone: { type: String, required: true },
    dropNote: { type: String },
    dropLat: { type: Number, default: 12.9716 },
    dropLng: { type: Number, default: 77.6412 },
    paymentLabel: { type: String, required: true },
    status: {
      type: String,
      enum: ['PENDING_ACCEPTANCE', 'ACCEPTED', 'PICKED_UP', 'OUT_FOR_DELIVERY', 'DELIVERED', 'REJECTED', 'CANCELLED'],
      default: 'PENDING_ACCEPTANCE',
      index: true,
    },
    acceptedAt: { type: Date },
    completedAt: { type: Date },
  },
  { timestamps: true }
);

export interface DeliveryStopDocument extends Document {
  _id: Types.ObjectId;
  assignmentId: Types.ObjectId;
  shopOrderId?: Types.ObjectId;
  shopId?: Types.ObjectId;
  stopOrder: number;
  stopType: StopType;
  title: string;
  addressLine: string;
  latitude: number;
  longitude: number;
  distanceKm: number;
  arrivedAt?: Date;
  completedAt?: Date;
}

const deliveryStopSchema = new Schema<DeliveryStopDocument>({
  assignmentId: { type: Schema.Types.ObjectId, ref: 'DeliveryAssignment', required: true, index: true },
  shopOrderId: { type: Schema.Types.ObjectId, ref: 'ShopOrder' },
  shopId: { type: Schema.Types.ObjectId, ref: 'Shop' },
  stopOrder: { type: Number, required: true },
  stopType: { type: String, enum: ['PICKUP', 'CONSOLIDATION', 'DROP'], required: true },
  title: { type: String, required: true },
  addressLine: { type: String, required: true },
  latitude: { type: Number, default: 12.9784 },
  longitude: { type: Number, default: 77.6408 },
  distanceKm: { type: Number, default: 0.5 },
  arrivedAt: { type: Date },
  completedAt: { type: Date },
});

export interface DeliveryPackageDocument extends Document {
  _id: Types.ObjectId;
  assignmentId: Types.ObjectId;
  shopOrderId: Types.ObjectId;
  shopId: Types.ObjectId;
  customerId: Types.ObjectId;
  packageCode: string;
  description: string;
  pickupVerified: boolean;
  handoverVerified: boolean;
}

const deliveryPackageSchema = new Schema<DeliveryPackageDocument>(
  {
    assignmentId: { type: Schema.Types.ObjectId, ref: 'DeliveryAssignment', required: true, index: true },
    shopOrderId: { type: Schema.Types.ObjectId, ref: 'ShopOrder', required: true },
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
    packageCode: { type: String, required: true, unique: true },
    description: { type: String, required: true },
    pickupVerified: { type: Boolean, default: false },
    handoverVerified: { type: Boolean, default: false },
  },
  { timestamps: true }
);

export interface QRTokenDocument extends Document {
  _id: Types.ObjectId;
  packageId: Types.ObjectId;
  orderId: Types.ObjectId;
  shopOrderId: Types.ObjectId;
  purpose: QRPurpose;
  tokenHash: string;
  tokenPrefix: string;
  issuedToUserId?: Types.ObjectId;
  expiresAt: Date;
  usedAt?: Date;
  revokedAt?: Date;
  scanCount: number;
}

const qrTokenSchema = new Schema<QRTokenDocument>(
  {
    packageId: { type: Schema.Types.ObjectId, ref: 'DeliveryPackage', required: true },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true },
    shopOrderId: { type: Schema.Types.ObjectId, ref: 'ShopOrder', required: true },
    purpose: { type: String, enum: ['PICKUP', 'HANDOVER', 'GROUP_INVITE'], required: true },
    tokenHash: { type: String, required: true, unique: true },
    tokenPrefix: { type: String, required: true },
    issuedToUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date },
    revokedAt: { type: Date },
    scanCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);
qrTokenSchema.index({ packageId: 1, purpose: 1 });

export interface QRScanHistoryDocument extends Document {
  _id: Types.ObjectId;
  qrTokenId?: Types.ObjectId;
  packageId?: Types.ObjectId;
  scannerUserId: Types.ObjectId;
  purpose: QRPurpose;
  result: QRVerificationResult;
  note?: string;
  latitude?: number;
  longitude?: number;
  scannedAt: Date;
}

const qrScanHistorySchema = new Schema<QRScanHistoryDocument>({
  qrTokenId: { type: Schema.Types.ObjectId, ref: 'QRToken' },
  packageId: { type: Schema.Types.ObjectId, ref: 'DeliveryPackage' },
  scannerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  purpose: { type: String, enum: ['PICKUP', 'HANDOVER', 'GROUP_INVITE'], required: true },
  result: {
    type: String,
    enum: ['VERIFIED', 'INVALID_TOKEN', 'EXPIRED', 'ALREADY_SCANNED', 'UNAUTHORISED'],
    required: true,
  },
  note: { type: String },
  latitude: { type: Number },
  longitude: { type: Number },
  scannedAt: { type: Date, default: Date.now },
});

export interface DeliveryStatusHistoryDocument extends Document {
  _id: Types.ObjectId;
  assignmentId: Types.ObjectId;
  status: AssignmentStatus;
  actorUserId: Types.ObjectId;
  latitude?: number;
  longitude?: number;
  note?: string;
  createdAt: Date;
}

const deliveryStatusHistorySchema = new Schema<DeliveryStatusHistoryDocument>(
  {
    assignmentId: { type: Schema.Types.ObjectId, ref: 'DeliveryAssignment', required: true, index: true },
    status: { type: String, required: true },
    actorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    latitude: { type: Number },
    longitude: { type: Number },
    note: { type: String },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export interface DeliveryPayoutDocument extends Document {
  _id: Types.ObjectId;
  partnerId: Types.ObjectId;
  assignmentId?: Types.ObjectId;
  entryType: string;
  title: string;
  subtitle: string;
  amount: number;
  bankAccountMasked: string;
  status: SettlementStatus;
  settledAt?: Date;
  createdAt: Date;
}

const deliveryPayoutSchema = new Schema<DeliveryPayoutDocument>(
  {
    partnerId: { type: Schema.Types.ObjectId, ref: 'DeliveryPartner', required: true, index: true },
    assignmentId: { type: Schema.Types.ObjectId, ref: 'DeliveryAssignment' },
    entryType: { type: String, default: 'CREDIT' },
    title: { type: String, required: true },
    subtitle: { type: String, required: true },
    amount: { type: Number, required: true },
    bankAccountMasked: { type: String, default: 'SBI ••7104' },
    status: {
      type: String,
      enum: ['PENDING', 'PROCESSING', 'SETTLED', 'ON_HOLD'],
      default: 'PENDING',
    },
    settledAt: { type: Date },
  },
  { timestamps: true }
);

export const DeliveryAssignmentModel = model<DeliveryAssignmentDocument>(
  'DeliveryAssignment',
  deliveryAssignmentSchema
);
export const DeliveryStopModel = model<DeliveryStopDocument>(
  'DeliveryStop',
  deliveryStopSchema
);
export const DeliveryPackageModel = model<DeliveryPackageDocument>(
  'DeliveryPackage',
  deliveryPackageSchema
);
export const QRTokenModel = model<QRTokenDocument>('QRToken', qrTokenSchema);
export const QRScanHistoryModel = model<QRScanHistoryDocument>(
  'QRScanHistory',
  qrScanHistorySchema
);
export const DeliveryStatusHistoryModel = model<DeliveryStatusHistoryDocument>(
  'DeliveryStatusHistory',
  deliveryStatusHistorySchema
);
export const DeliveryPayoutModel = model<DeliveryPayoutDocument>(
  'DeliveryPayout',
  deliveryPayoutSchema
);
