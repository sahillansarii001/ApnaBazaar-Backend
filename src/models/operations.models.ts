import { Schema, model, type Document, type Types } from 'mongoose';
import type {
  NotificationChannel,
  NotificationDeliveryStatus,
  TicketPriority,
  TicketStatus,
} from '@/constants/domainRules';

export interface NotificationDocument extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  title: string;
  body: string;
  category: string;
  channel: NotificationChannel;
  deliveryStatus: NotificationDeliveryStatus;
  failureReason?: string;
  data?: Record<string, unknown>;
  readAt?: Date;
  sentAt?: Date;
  createdAt: Date;
}

const notificationSchema = new Schema<NotificationDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true },
    body: { type: String, required: true },
    category: { type: String, required: true },
    channel: {
      type: String,
      enum: ['PUSH', 'EMAIL', 'SMS', 'WHATSAPP', 'IN_APP'],
      default: 'IN_APP',
    },
    deliveryStatus: {
      type: String,
      enum: ['QUEUED', 'SENT', 'DELIVERED', 'FAILED'],
      default: 'QUEUED',
    },
    failureReason: { type: String },
    data: { type: Schema.Types.Mixed },
    readAt: { type: Date },
    sentAt: { type: Date },
  },
  { timestamps: true }
);

export interface NotificationDeviceDocument extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  deviceToken: string;
  platform: string;
  isActive: boolean;
}

const notificationDeviceSchema = new Schema<NotificationDeviceDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    deviceToken: { type: String, required: true },
    platform: { type: String, required: true },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);
notificationDeviceSchema.index({ userId: 1, deviceToken: 1 }, { unique: true });

export interface ReviewDocument extends Document {
  _id: Types.ObjectId;
  customerId: Types.ObjectId;
  orderId: Types.ObjectId;
  shopId: Types.ObjectId;
  productId?: Types.ObjectId;
  rating: number;
  comment?: string;
  isVerifiedPurchase: boolean;
  isHidden: boolean;
  createdAt: Date;
}

const reviewSchema = new Schema<ReviewDocument>(
  {
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true },
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true, index: true },
    productId: { type: Schema.Types.ObjectId, ref: 'Product' },
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String },
    isVerifiedPurchase: { type: Boolean, default: true },
    isHidden: { type: Boolean, default: false },
  },
  { timestamps: true }
);
reviewSchema.index({ customerId: 1, orderId: 1, shopId: 1 }, { unique: true });

export interface SupportTicketDocument extends Document {
  _id: Types.ObjectId;
  ticketCode: string;
  customerId: Types.ObjectId;
  orderId?: Types.ObjectId;
  subject: string;
  description: string;
  priority: TicketPriority;
  status: TicketStatus;
  assignedAdminId?: Types.ObjectId;
  resolutionNote?: string;
  createdAt: Date;
}

const supportTicketSchema = new Schema<SupportTicketDocument>(
  {
    ticketCode: { type: String, required: true, unique: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true, index: true },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order' },
    subject: { type: String, required: true },
    description: { type: String, required: true },
    priority: {
      type: String,
      enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'],
      default: 'MEDIUM',
    },
    status: {
      type: String,
      enum: ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'ESCALATED', 'CLOSED'],
      default: 'OPEN',
    },
    assignedAdminId: { type: Schema.Types.ObjectId, ref: 'User' },
    resolutionNote: { type: String },
  },
  { timestamps: true }
);

export interface SupportTicketReplyDocument extends Document {
  _id: Types.ObjectId;
  ticketId: Types.ObjectId;
  authorUserId: Types.ObjectId;
  message: string;
  createdAt: Date;
}

const supportTicketReplySchema = new Schema<SupportTicketReplyDocument>(
  {
    ticketId: { type: Schema.Types.ObjectId, ref: 'SupportTicket', required: true, index: true },
    authorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    message: { type: String, required: true },
  },
  { timestamps: true }
);

export interface ServiceAreaDocument extends Document {
  _id: Types.ObjectId;
  name: string;
  city: string;
  pinCodes: string[];
  centerLat: number;
  centerLng: number;
  radiusKm: number;
  isActive: boolean;
}

const serviceAreaSchema = new Schema<ServiceAreaDocument>(
  {
    name: { type: String, required: true, unique: true },
    city: { type: String, required: true },
    pinCodes: { type: [String], default: [] },
    centerLat: { type: Number, required: true },
    centerLng: { type: Number, required: true },
    radiusKm: { type: Number, default: 8 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export interface PlatformSettingDocument extends Document {
  _id: Types.ObjectId;
  key: string;
  valueJson: Record<string, unknown>;
  updatedById?: Types.ObjectId;
}

const platformSettingSchema = new Schema<PlatformSettingDocument>(
  {
    key: { type: String, required: true, unique: true },
    valueJson: { type: Schema.Types.Mixed, required: true },
    updatedById: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

export const NotificationModel = model<NotificationDocument>(
  'Notification',
  notificationSchema
);
export const NotificationDeviceModel = model<NotificationDeviceDocument>(
  'NotificationDevice',
  notificationDeviceSchema
);
export const ReviewModel = model<ReviewDocument>('Review', reviewSchema);
export const SupportTicketModel = model<SupportTicketDocument>(
  'SupportTicket',
  supportTicketSchema
);
export const SupportTicketReplyModel = model<SupportTicketReplyDocument>(
  'SupportTicketReply',
  supportTicketReplySchema
);
export const ServiceAreaModel = model<ServiceAreaDocument>(
  'ServiceArea',
  serviceAreaSchema
);
export const PlatformSettingModel = model<PlatformSettingDocument>(
  'PlatformSetting',
  platformSettingSchema
);

export interface OrderMessageDocument extends Document {
  _id: Types.ObjectId;
  orderId: Types.ObjectId;
  senderUserId: Types.ObjectId;
  senderRole: string;
  senderName: string;
  message: string;
  createdAt: Date;
}

const orderMessageSchema = new Schema<OrderMessageDocument>(
  {
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
    senderUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    senderRole: { type: String, required: true },
    senderName: { type: String, required: true },
    message: { type: String, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export const OrderMessageModel = model<OrderMessageDocument>('OrderMessage', orderMessageSchema);
