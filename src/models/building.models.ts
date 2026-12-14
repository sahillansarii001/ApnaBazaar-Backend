import { Schema, model, type Document, type Types } from 'mongoose';
import type {
  AnnouncementCategory,
  ApprovalStatus,
  FlatOccupancyStatus,
} from '@/constants/domainRules';

export interface BuildingDocument extends Document {
  _id: Types.ObjectId;
  code: string;
  name: string;
  societyFullName: string;
  addressLine: string;
  area: string;
  city: string;
  state?: string;
  pinCode: string;
  latitude: number;
  longitude: number;
  gateInstructions: string;
  totalFloors?: number;
  totalFlats?: number;
  imageKey: string;
  imageUrl?: string;
  approvalStatus: ApprovalStatus;
  deletedAt?: Date;
}

const buildingSchema = new Schema<BuildingDocument>(
  {
    code: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    societyFullName: { type: String, required: true },
    addressLine: { type: String, required: true },
    area: { type: String, required: true },
    city: { type: String, default: 'Bengaluru' },
    state: { type: String, default: 'Karnataka' },
    pinCode: { type: String, default: '560038' },
    latitude: { type: Number, default: 12.9716 },
    longitude: { type: Number, default: 77.6412 },
    gateInstructions: { type: String, default: 'Gate 1 Entry' },
    totalFloors: { type: Number },
    totalFlats: { type: Number },
    imageKey: { type: String, default: 'greenHeightsBuilding' },
    imageUrl: { type: String },
    approvalStatus: {
      type: String,
      enum: ['PENDING', 'APPROVED', 'REJECTED', 'DOCS_REQUESTED'],
      default: 'APPROVED',
    },
    deletedAt: { type: Date },
  },
  { timestamps: true }
);

export interface BuildingFloorDocument extends Document {
  _id: Types.ObjectId;
  buildingId: Types.ObjectId;
  name: string;
  floorOrder: number;
}

const buildingFloorSchema = new Schema<BuildingFloorDocument>(
  {
    buildingId: { type: Schema.Types.ObjectId, ref: 'Building', required: true, index: true },
    name: { type: String, required: true },
    floorOrder: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export interface FlatDocument extends Document {
  _id: Types.ObjectId;
  floorId: Types.ObjectId;
  buildingId: Types.ObjectId;
  flatNumber: string;
  residentName: string;
  occupancyStatus: FlatOccupancyStatus;
}

const flatSchema = new Schema<FlatDocument>(
  {
    floorId: { type: Schema.Types.ObjectId, ref: 'BuildingFloor', required: true, index: true },
    buildingId: { type: Schema.Types.ObjectId, ref: 'Building', required: true },
    flatNumber: { type: String, required: true },
    residentName: { type: String, default: 'Unassigned' },
    occupancyStatus: {
      type: String,
      enum: ['VERIFIED', 'VACANT', 'PENDING'],
      default: 'VACANT',
    },
  },
  { timestamps: true }
);
flatSchema.index({ buildingId: 1, flatNumber: 1 }, { unique: true });

export interface ResidentMembershipDocument extends Document {
  _id: Types.ObjectId;
  buildingId: Types.ObjectId;
  userId: Types.ObjectId;
  fullName: string;
  maskedPhone: string;
  flatInfo: string;
  documentNote: string;
  privateDocumentKey?: string;
  status: ApprovalStatus;
  reviewedById?: Types.ObjectId;
  reviewedAt?: Date;
}

const residentMembershipSchema = new Schema<ResidentMembershipDocument>(
  {
    buildingId: { type: Schema.Types.ObjectId, ref: 'Building', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    fullName: { type: String, required: true },
    maskedPhone: { type: String, required: true },
    flatInfo: { type: String, required: true },
    documentNote: { type: String, required: true },
    privateDocumentKey: { type: String },
    status: {
      type: String,
      enum: ['PENDING', 'APPROVED', 'REJECTED', 'DOCS_REQUESTED'],
      default: 'PENDING',
    },
    reviewedById: { type: Schema.Types.ObjectId, ref: 'User' },
    reviewedAt: { type: Date },
  },
  { timestamps: true }
);
residentMembershipSchema.index({ buildingId: 1, userId: 1 }, { unique: true });

export interface BuildingDeliverySlotDocument extends Document {
  _id: Types.ObjectId;
  buildingId: Types.ObjectId;
  title: string;
  windowStart: string;
  windowEnd: string;
  capacityCount: number;
  bookedCount: number;
  isActive: boolean;
}

const buildingDeliverySlotSchema = new Schema<BuildingDeliverySlotDocument>(
  {
    buildingId: { type: Schema.Types.ObjectId, ref: 'Building', required: true, index: true },
    title: { type: String, required: true },
    windowStart: { type: String, required: true },
    windowEnd: { type: String, required: true },
    capacityCount: { type: Number, default: 15 },
    bookedCount: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export interface AnnouncementDocument extends Document {
  _id: Types.ObjectId;
  buildingId: Types.ObjectId;
  authorUserId: Types.ObjectId;
  category: AnnouncementCategory;
  title: string;
  body: string;
  recipientCount: number;
  deletedAt?: Date;
  createdAt: Date;
}

const announcementSchema = new Schema<AnnouncementDocument>(
  {
    buildingId: { type: Schema.Types.ObjectId, ref: 'Building', required: true, index: true },
    authorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    category: {
      type: String,
      enum: ['DELIVERY_SCHEDULE', 'MAINTENANCE', 'PLATFORM_UPDATE'],
      required: true,
    },
    title: { type: String, required: true },
    body: { type: String, required: true },
    recipientCount: { type: Number, default: 0 },
    deletedAt: { type: Date },
  },
  { timestamps: true }
);

export const BuildingModel = model<BuildingDocument>('Building', buildingSchema);
export const BuildingFloorModel = model<BuildingFloorDocument>(
  'BuildingFloor',
  buildingFloorSchema
);
export const FlatModel = model<FlatDocument>('Flat', flatSchema);
export const ResidentMembershipModel = model<ResidentMembershipDocument>(
  'ResidentMembership',
  residentMembershipSchema
);
export const BuildingDeliverySlotModel = model<BuildingDeliverySlotDocument>(
  'BuildingDeliverySlot',
  buildingDeliverySlotSchema
);
export const AnnouncementModel = model<AnnouncementDocument>(
  'Announcement',
  announcementSchema
);
