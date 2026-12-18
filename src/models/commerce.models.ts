import { Schema, model, type Document, type Types } from 'mongoose';
import type {
  BuildingBulkOrderStatus,
  CampaignFundingSource,
  CouponDiscountType,
  GroupCampaignStatus,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  RefundStatus,
  SettlementStatus,
  ShortfallPolicy,
} from '@/constants/domainRules';

export interface CartDocument extends Document {
  _id: Types.ObjectId;
  customerId: Types.ObjectId;
  couponCode?: string;
}

const cartSchema = new Schema<CartDocument>(
  {
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true, unique: true },
    couponCode: { type: String },
  },
  { timestamps: true }
);

export interface CartItemDocument extends Document {
  _id: Types.ObjectId;
  cartId: Types.ObjectId;
  productId: Types.ObjectId;
  shopId: Types.ObjectId;
  packOptionId?: Types.ObjectId;
  groupCampaignId?: Types.ObjectId;
  quantity: number;
  isGroupDeal: boolean;
}

const cartItemSchema = new Schema<CartItemDocument>(
  {
    cartId: { type: Schema.Types.ObjectId, ref: 'Cart', required: true, index: true },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    packOptionId: { type: Schema.Types.ObjectId, ref: 'ProductPackOption' },
    groupCampaignId: { type: Schema.Types.ObjectId, ref: 'GroupCampaign' },
    quantity: { type: Number, required: true, min: 1 },
    isGroupDeal: { type: Boolean, default: false },
  },
  { timestamps: true }
);
cartItemSchema.index({ cartId: 1, productId: 1, shopId: 1, isGroupDeal: 1 }, { unique: true });

export interface GroupCampaignDocument extends Document {
  _id: Types.ObjectId;
  campaignCode: string;
  inviteToken: string;
  title: string;
  productId: Types.ObjectId;
  shopId: Types.ObjectId;
  buildingId?: Types.ObjectId;
  buildingName: string;
  creatorUserId: Types.ObjectId;
  creatorName: string;
  creatorInitials: string;
  targetQuantity: number;
  currentQuantity: number;
  unitLabel: string;
  regularPrice: number;
  currentPrice: number;
  fundingSource: CampaignFundingSource;
  shortfallPolicy: ShortfallPolicy;
  startsAt: Date;
  deadlineAt: Date;
  completedAt?: Date;
  status: GroupCampaignStatus;
}

const groupCampaignSchema = new Schema<GroupCampaignDocument>(
  {
    campaignCode: { type: String, required: true, unique: true },
    inviteToken: { type: String, required: true, unique: true },
    title: { type: String, required: true },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    buildingId: { type: Schema.Types.ObjectId, ref: 'Building' },
    buildingName: { type: String, required: true },
    creatorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    creatorName: { type: String, required: true },
    creatorInitials: { type: String, required: true },
    targetQuantity: { type: Number, required: true },
    currentQuantity: { type: Number, default: 0 },
    unitLabel: { type: String, required: true },
    regularPrice: { type: Number, required: true },
    currentPrice: { type: Number, required: true },
    fundingSource: {
      type: String,
      enum: ['VENDOR', 'PLATFORM_COFUNDED'],
      default: 'VENDOR',
    },
    shortfallPolicy: {
      type: String,
      enum: ['CANCEL_AND_REFUND', 'OFFER_REGULAR_WITH_CONSENT'],
      default: 'CANCEL_AND_REFUND',
    },
    startsAt: { type: Date, default: Date.now },
    deadlineAt: { type: Date, required: true },
    completedAt: { type: Date },
    status: {
      type: String,
      enum: ['ACTIVE', 'TARGET_REACHED', 'COMPLETED', 'EXPIRED_SHORTFALL', 'CANCELLED'],
      default: 'ACTIVE',
    },
  },
  { timestamps: true }
);
groupCampaignSchema.index({ status: 1, deadlineAt: 1 });
groupCampaignSchema.index({ shopId: 1, productId: 1, status: 1 });

export interface GroupDiscountTierDocument extends Document {
  _id: Types.ObjectId;
  campaignId: Types.ObjectId;
  rangeLabel: string;
  minQuantity: number;
  maxQuantity?: number;
  pricePerUnit: number;
  sortOrder: number;
}

const groupDiscountTierSchema = new Schema<GroupDiscountTierDocument>({
  campaignId: { type: Schema.Types.ObjectId, ref: 'GroupCampaign', required: true, index: true },
  rangeLabel: { type: String, required: true },
  minQuantity: { type: Number, required: true },
  maxQuantity: { type: Number },
  pricePerUnit: { type: Number, required: true },
  sortOrder: { type: Number, default: 0 },
});

export interface GroupParticipantDocument extends Document {
  _id: Types.ObjectId;
  campaignId: Types.ObjectId;
  userId: Types.ObjectId;
  participantName: string;
  initials: string;
  flatLabel: string;
  quantity: number;
  unitPriceAtLock: number;
  isCreator: boolean;
  regularConsentAccepted: boolean;
  isOrderDone: boolean;
  orderDoneAt?: Date;
  shopOrderId?: Types.ObjectId;
  joinedAt: Date;
}

const groupParticipantSchema = new Schema<GroupParticipantDocument>(
  {
    campaignId: { type: Schema.Types.ObjectId, ref: 'GroupCampaign', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    participantName: { type: String, required: true },
    initials: { type: String, required: true },
    flatLabel: { type: String, required: true },
    quantity: { type: Number, required: true, min: 1 },
    unitPriceAtLock: { type: Number, required: true },
    isCreator: { type: Boolean, default: false },
    regularConsentAccepted: { type: Boolean, default: false },
    isOrderDone: { type: Boolean, default: false },
    orderDoneAt: { type: Date },
    shopOrderId: { type: Schema.Types.ObjectId, ref: 'ShopOrder' },
    joinedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);
groupParticipantSchema.index({ campaignId: 1, userId: 1 }, { unique: true });

export interface BuildingBulkOrderParticipant {
  userId: Types.ObjectId;
  name: string;
  flatLabel: string;
  quantity: number;
}

export interface BuildingBulkOrderDocument extends Document {
  _id: Types.ObjectId;
  bulkOrderNumber: string;
  buildingId?: Types.ObjectId;
  buildingName: string;
  campaignId?: Types.ObjectId;
  campaignCode?: string;
  createdByUserId: Types.ObjectId;
  productId: Types.ObjectId;
  productName: string;
  packLabel: string;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  participants: BuildingBulkOrderParticipant[];
  status: BuildingBulkOrderStatus;
  acceptedByVendorId?: Types.ObjectId;
  acceptedByShopId?: Types.ObjectId;
  acceptedByUserId?: Types.ObjectId;
  acceptedAt?: Date;
  outForDeliveryAt?: Date;
  deliveredAt?: Date;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  createdAt?: Date;
  updatedAt?: Date;
}

const buildingBulkOrderSchema = new Schema<BuildingBulkOrderDocument>(
  {
    bulkOrderNumber: { type: String, required: true, unique: true },
    buildingId: { type: Schema.Types.ObjectId, ref: 'Building', index: true },
    buildingName: { type: String, required: true },
    campaignId: { type: Schema.Types.ObjectId, ref: 'GroupCampaign', index: true },
    campaignCode: { type: String },
    createdByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    productName: { type: String, required: true },
    packLabel: { type: String, required: true },
    quantity: { type: Number, required: true, min: 1 },
    unitPrice: { type: Number, required: true },
    totalAmount: { type: Number, required: true },
    participants: [
      {
        _id: false,
        userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
        name: { type: String, required: true },
        flatLabel: { type: String, required: true },
        quantity: { type: Number, required: true },
      },
    ],
    status: {
      type: String,
      enum: ['OPEN', 'ACCEPTED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'],
      default: 'OPEN',
      index: true,
    },
    acceptedByVendorId: { type: Schema.Types.ObjectId, ref: 'Vendor' },
    acceptedByShopId: { type: Schema.Types.ObjectId, ref: 'Shop' },
    acceptedByUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    acceptedAt: { type: Date },
    outForDeliveryAt: { type: Date },
    deliveredAt: { type: Date },
    paymentMethod: {
      type: String,
      enum: ['UPI', 'CARD', 'NET_BANKING', 'COD'],
      default: 'COD',
    },
    paymentStatus: {
      type: String,
      enum: [
        'PENDING',
        'AUTHORIZED',
        'CAPTURED',
        'FAILED',
        'REFUND_PENDING',
        'REFUNDED',
        'PARTIALLY_REFUNDED',
      ],
      default: 'PENDING',
    },
  },
  { timestamps: true }
);
buildingBulkOrderSchema.index({ status: 1, createdAt: -1 });

export interface OrderDocument extends Document {
  _id: Types.ObjectId;
  orderNumber: string;
  customerId: Types.ObjectId;
  buildingName: string;
  flatLabel: string;
  deliveryAddressSnapshot: string;
  couponId?: Types.ObjectId;
  couponCode?: string;
  regularSubtotal: number;
  groupSavingsAmount: number;
  couponDiscountAmount: number;
  deliveryFee: number;
  payableTotal: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  overallStatus: OrderStatus;
  isGroupOrder: boolean;
  idempotencyKey?: string;
  placedAt: Date;
}

const orderSchema = new Schema<OrderDocument>(
  {
    orderNumber: { type: String, required: true, unique: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true, index: true },
    buildingName: { type: String, required: true },
    flatLabel: { type: String, required: true },
    deliveryAddressSnapshot: { type: String, required: true },
    couponId: { type: Schema.Types.ObjectId, ref: 'Coupon' },
    couponCode: { type: String },
    regularSubtotal: { type: Number, required: true },
    groupSavingsAmount: { type: Number, default: 0 },
    couponDiscountAmount: { type: Number, default: 0 },
    deliveryFee: { type: Number, required: true },
    payableTotal: { type: Number, required: true },
    paymentMethod: {
      type: String,
      enum: ['UPI', 'CARD', 'NET_BANKING', 'COD'],
      required: true,
    },
    paymentStatus: {
      type: String,
      enum: ['PENDING', 'AUTHORIZED', 'CAPTURED', 'FAILED', 'REFUND_PENDING', 'REFUNDED', 'PARTIALLY_REFUNDED'],
      default: 'PENDING',
    },
    overallStatus: { type: String, required: true, default: 'PENDING_PAYMENT', index: true },
    isGroupOrder: { type: Boolean, default: false },
    idempotencyKey: { type: String, index: true },
    placedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

export interface ShopOrderDocument extends Document {
  _id: Types.ObjectId;
  orderId: Types.ObjectId;
  shopId: Types.ObjectId;
  vendorOrderNumber: string;
  subtotal: number;
  discountAmount: number;
  platformCommission: number;
  netShopAmount: number;
  status: OrderStatus;
  rejectionReasonCode?: string;
  rejectionReason?: string;
  isGroupDeal: boolean;
  placedAt: Date;
}

const shopOrderSchema = new Schema<ShopOrderDocument>(
  {
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true, index: true },
    vendorOrderNumber: { type: String, required: true },
    subtotal: { type: Number, required: true },
    discountAmount: { type: Number, default: 0 },
    platformCommission: { type: Number, required: true },
    netShopAmount: { type: Number, required: true },
    status: { type: String, required: true, default: 'PENDING_PAYMENT' },
    rejectionReasonCode: { type: String },
    rejectionReason: { type: String },
    isGroupDeal: { type: Boolean, default: false },
    placedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);
shopOrderSchema.index({ shopId: 1, status: 1, placedAt: -1 });

export interface OrderItemDocument extends Document {
  _id: Types.ObjectId;
  shopOrderId: Types.ObjectId;
  productId: Types.ObjectId;
  productName: string;
  packLabel: string;
  quantity: number;
  unitPrice: number;
  mrpUnitPrice: number;
  lineTotal: number;
  isGroupDeal: boolean;
  groupCampaignId?: Types.ObjectId;
}

const orderItemSchema = new Schema<OrderItemDocument>({
  shopOrderId: { type: Schema.Types.ObjectId, ref: 'ShopOrder', required: true, index: true },
  productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
  productName: { type: String, required: true },
  packLabel: { type: String, required: true },
  quantity: { type: Number, required: true },
  unitPrice: { type: Number, required: true },
  mrpUnitPrice: { type: Number, required: true },
  lineTotal: { type: Number, required: true },
  isGroupDeal: { type: Boolean, default: false },
  groupCampaignId: { type: Schema.Types.ObjectId, ref: 'GroupCampaign' },
});

export interface OrderStatusHistoryDocument extends Document {
  _id: Types.ObjectId;
  orderId: Types.ObjectId;
  shopOrderId?: Types.ObjectId;
  fromStatus?: OrderStatus;
  toStatus: OrderStatus;
  changedByUserId: Types.ObjectId;
  note?: string;
  createdAt: Date;
}

const orderStatusHistorySchema = new Schema<OrderStatusHistoryDocument>(
  {
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
    shopOrderId: { type: Schema.Types.ObjectId, ref: 'ShopOrder' },
    fromStatus: { type: String },
    toStatus: { type: String, required: true },
    changedByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    note: { type: String },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export interface PaymentDocument extends Document {
  _id: Types.ObjectId;
  orderId: Types.ObjectId;
  customerId: Types.ObjectId;
  provider: string;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  razorpaySignature?: string;
  amount: number;
  currency: string;
  method: PaymentMethod;
  status: PaymentStatus;
  failureReason?: string;
  capturedAt?: Date;
}

const paymentSchema = new Schema<PaymentDocument>(
  {
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
    provider: { type: String, default: 'RAZORPAY' },
    razorpayOrderId: { type: String, index: true },
    razorpayPaymentId: { type: String, index: true },
    razorpaySignature: { type: String },
    amount: { type: Number, required: true },
    currency: { type: String, default: 'INR' },
    method: { type: String, enum: ['UPI', 'CARD', 'NET_BANKING', 'COD'], required: true },
    status: {
      type: String,
      enum: ['PENDING', 'AUTHORIZED', 'CAPTURED', 'FAILED', 'REFUND_PENDING', 'REFUNDED', 'PARTIALLY_REFUNDED'],
      default: 'PENDING',
    },
    failureReason: { type: String },
    capturedAt: { type: Date },
  },
  { timestamps: true }
);

export interface PaymentAllocationDocument extends Document {
  _id: Types.ObjectId;
  paymentId: Types.ObjectId;
  shopOrderId: Types.ObjectId;
  shopId: Types.ObjectId;
  grossAmount: number;
  platformCommission: number;
  deliveryFeeShare: number;
  vendorNetAmount: number;
}

const paymentAllocationSchema = new Schema<PaymentAllocationDocument>({
  paymentId: { type: Schema.Types.ObjectId, ref: 'Payment', required: true, index: true },
  shopOrderId: { type: Schema.Types.ObjectId, ref: 'ShopOrder', required: true },
  shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
  grossAmount: { type: Number, required: true },
  platformCommission: { type: Number, required: true },
  deliveryFeeShare: { type: Number, required: true },
  vendorNetAmount: { type: Number, required: true },
});

export interface WebhookEventDocument extends Document {
  _id: Types.ObjectId;
  provider: string;
  providerEventId: string;
  eventType: string;
  payloadJson: Record<string, unknown>;
  processedAt: Date;
}

const webhookEventSchema = new Schema<WebhookEventDocument>({
  provider: { type: String, required: true },
  providerEventId: { type: String, required: true, unique: true },
  eventType: { type: String, required: true },
  payloadJson: { type: Schema.Types.Mixed, required: true },
  processedAt: { type: Date, default: Date.now },
});

export interface RefundDocument extends Document {
  _id: Types.ObjectId;
  orderId: Types.ObjectId;
  shopOrderId?: Types.ObjectId;
  paymentId: Types.ObjectId;
  customerId: Types.ObjectId;
  razorpayRefundId?: string;
  amount: number;
  reason: string;
  status: RefundStatus;
  reviewedById?: Types.ObjectId;
  processedAt?: Date;
  previousOrderStatus?: string;
  previousShopOrderStatuses?: { shopOrderId: Types.ObjectId; status: string }[];
}

const refundSchema = new Schema<RefundDocument>(
  {
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
    shopOrderId: { type: Schema.Types.ObjectId, ref: 'ShopOrder' },
    paymentId: { type: Schema.Types.ObjectId, ref: 'Payment', required: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
    razorpayRefundId: { type: String },
    amount: { type: Number, required: true },
    reason: { type: String, required: true },
    status: {
      type: String,
      enum: ['REQUESTED', 'APPROVED', 'PROCESSED', 'REJECTED'],
      default: 'REQUESTED',
    },
    reviewedById: { type: Schema.Types.ObjectId, ref: 'User' },
    processedAt: { type: Date },
    previousOrderStatus: { type: String },
    previousShopOrderStatuses: [
      {
        _id: false,
        shopOrderId: { type: Schema.Types.ObjectId, ref: 'ShopOrder' },
        status: { type: String },
      },
    ],
  },
  { timestamps: true }
);

export interface VendorSettlementDocument extends Document {
  _id: Types.ObjectId;
  vendorId: Types.ObjectId;
  shopId: Types.ObjectId;
  orderId?: Types.ObjectId;
  shopOrderId?: Types.ObjectId;
  entryType: string;
  title: string;
  subtitle: string;
  grossAmount: number;
  platformFee: number;
  netAmount: number;
  bankAccountMasked: string;
  status: SettlementStatus;
  settledAt?: Date;
}

const vendorSettlementSchema = new Schema<VendorSettlementDocument>(
  {
    vendorId: { type: Schema.Types.ObjectId, ref: 'Vendor', required: true, index: true },
    shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order' },
    shopOrderId: { type: Schema.Types.ObjectId, ref: 'ShopOrder' },
    entryType: { type: String, default: 'CREDIT' },
    title: { type: String, required: true },
    subtitle: { type: String, required: true },
    grossAmount: { type: Number, required: true },
    platformFee: { type: Number, default: 0 },
    netAmount: { type: Number, required: true },
    bankAccountMasked: { type: String, default: 'HDFC ••4821' },
    status: {
      type: String,
      enum: ['PENDING', 'PROCESSING', 'SETTLED', 'ON_HOLD'],
      default: 'PENDING',
    },
    settledAt: { type: Date },
  },
  { timestamps: true }
);

export interface CouponDocument extends Document {
  _id: Types.ObjectId;
  code: string;
  title: string;
  discountType: CouponDiscountType;
  discountValue: number;
  minOrderValue: number;
  maxDiscountAmount?: number;
  startsAt: Date;
  expiresAt: Date;
  usageLimit: number;
  usedCount: number;
  perUserLimit: number;
  firstGroupOrderOnly: boolean;
  isActive: boolean;
}

const couponSchema = new Schema<CouponDocument>(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    title: { type: String, required: true },
    discountType: { type: String, enum: ['PERCENTAGE', 'FIXED'], required: true },
    discountValue: { type: Number, required: true },
    minOrderValue: { type: Number, default: 0 },
    maxDiscountAmount: { type: Number },
    startsAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    usageLimit: { type: Number, default: 100 },
    usedCount: { type: Number, default: 0 },
    perUserLimit: { type: Number, default: 1 },
    firstGroupOrderOnly: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export interface CouponRedemptionDocument extends Document {
  _id: Types.ObjectId;
  couponId: Types.ObjectId;
  customerId: Types.ObjectId;
  orderId: Types.ObjectId;
  discountApplied: number;
  redeemedAt: Date;
}

const couponRedemptionSchema = new Schema<CouponRedemptionDocument>({
  couponId: { type: Schema.Types.ObjectId, ref: 'Coupon', required: true },
  customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
  orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true },
  discountApplied: { type: Number, required: true },
  redeemedAt: { type: Date, default: Date.now },
});
couponRedemptionSchema.index({ couponId: 1, customerId: 1, orderId: 1 }, { unique: true });

export const CartModel = model<CartDocument>('Cart', cartSchema);
export const CartItemModel = model<CartItemDocument>('CartItem', cartItemSchema);
export const GroupCampaignModel = model<GroupCampaignDocument>(
  'GroupCampaign',
  groupCampaignSchema
);
export const GroupDiscountTierModel = model<GroupDiscountTierDocument>(
  'GroupDiscountTier',
  groupDiscountTierSchema
);
export const GroupParticipantModel = model<GroupParticipantDocument>(
  'GroupParticipant',
  groupParticipantSchema
);
export const BuildingBulkOrderModel = model<BuildingBulkOrderDocument>(
  'BuildingBulkOrder',
  buildingBulkOrderSchema
);
export const OrderModel = model<OrderDocument>('Order', orderSchema);
export const ShopOrderModel = model<ShopOrderDocument>('ShopOrder', shopOrderSchema);
export const OrderItemModel = model<OrderItemDocument>('OrderItem', orderItemSchema);
export const OrderStatusHistoryModel = model<OrderStatusHistoryDocument>(
  'OrderStatusHistory',
  orderStatusHistorySchema
);
export const PaymentModel = model<PaymentDocument>('Payment', paymentSchema);
export const PaymentAllocationModel = model<PaymentAllocationDocument>(
  'PaymentAllocation',
  paymentAllocationSchema
);
export const WebhookEventModel = model<WebhookEventDocument>(
  'WebhookEvent',
  webhookEventSchema
);
export const RefundModel = model<RefundDocument>('Refund', refundSchema);
export const VendorSettlementModel = model<VendorSettlementDocument>(
  'VendorSettlement',
  vendorSettlementSchema
);
export const CouponModel = model<CouponDocument>('Coupon', couponSchema);
export const CouponRedemptionModel = model<CouponRedemptionDocument>(
  'CouponRedemption',
  couponRedemptionSchema
);
