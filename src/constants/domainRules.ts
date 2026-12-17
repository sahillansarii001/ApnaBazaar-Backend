export const ROLE_TYPES = [
  'CUSTOMER',
  'VENDOR',
  'DELIVERY_PARTNER',
  'BUILDING_ADMIN',
  'SUPER_ADMIN',
] as const;

export type RoleType = (typeof ROLE_TYPES)[number];

export type AccountStatus = 'ACTIVE' | 'PENDING_VERIFICATION' | 'SUSPENDED' | 'BLOCKED';
export type ApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'DOCS_REQUESTED';
export type PaymentMethod = 'UPI' | 'CARD' | 'NET_BANKING' | 'COD';
export type PaymentStatus =
  | 'PENDING'
  | 'AUTHORIZED'
  | 'CAPTURED'
  | 'FAILED'
  | 'REFUND_PENDING'
  | 'REFUNDED'
  | 'PARTIALLY_REFUNDED';

export type OrderStatus =
  | 'PENDING_PAYMENT'
  | 'CONFIRMED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'READY_FOR_PICKUP'
  | 'ASSIGNED_FOR_DELIVERY'
  | 'PICKED_UP'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED'
  | 'REFUND_PENDING'
  | 'REFUNDED'
  | 'FAILED';

export const VENDOR_REJECTION_REASON_CODES = [
  'OUT_OF_STOCK',
  'STORE_CLOSED',
  'PRODUCT_UNAVAILABLE',
  'DELIVERY_UNAVAILABLE',
  'INCORRECT_ORDER_DETAILS',
  'TECHNICAL_ISSUE',
  'OTHER',
] as const;

export type VendorRejectionReasonCode = (typeof VENDOR_REJECTION_REASON_CODES)[number];

export type GroupCampaignStatus =
  | 'ACTIVE'
  | 'TARGET_REACHED'
  | 'COMPLETED'
  | 'EXPIRED_SHORTFALL'
  | 'CANCELLED';

export type ShortfallPolicy = 'CANCEL_AND_REFUND' | 'OFFER_REGULAR_WITH_CONSENT';
export type CampaignFundingSource = 'VENDOR' | 'PLATFORM_COFUNDED';
export type BuildingBulkOrderStatus =
  | 'OPEN'
  | 'ACCEPTED'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export type AssignmentStatus =
  | 'PENDING_ACCEPTANCE'
  | 'ACCEPTED'
  | 'PICKED_UP'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'REJECTED'
  | 'CANCELLED';

export type StopType = 'PICKUP' | 'CONSOLIDATION' | 'DROP';
export type QRPurpose = 'PICKUP' | 'HANDOVER' | 'GROUP_INVITE';
export type QRVerificationResult =
  | 'VERIFIED'
  | 'INVALID_TOKEN'
  | 'EXPIRED'
  | 'ALREADY_SCANNED'
  | 'UNAUTHORISED';

export type FlatOccupancyStatus = 'VERIFIED' | 'VACANT' | 'PENDING';
export type AnnouncementCategory = 'DELIVERY_SCHEDULE' | 'MAINTENANCE' | 'PLATFORM_UPDATE';
export type NotificationChannel = 'PUSH' | 'EMAIL' | 'SMS' | 'WHATSAPP' | 'IN_APP';
export type NotificationDeliveryStatus = 'QUEUED' | 'SENT' | 'DELIVERED' | 'FAILED';
export type RefundStatus = 'REQUESTED' | 'APPROVED' | 'PROCESSED' | 'REJECTED';
export type SettlementStatus = 'PENDING' | 'PROCESSING' | 'SETTLED' | 'ON_HOLD';
export type CouponDiscountType = 'PERCENTAGE' | 'FIXED';
export type TicketStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'ESCALATED' | 'CLOSED';
export type TicketPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type ClientRoleSlug =
  | 'customer'
  | 'vendor'
  | 'delivery'
  | 'super-admin'
  | 'building-admin';

export const ROLE_ENUM_TO_CLIENT_SLUG: Record<RoleType, ClientRoleSlug> = {
  CUSTOMER: 'customer',
  VENDOR: 'vendor',
  DELIVERY_PARTNER: 'delivery',
  SUPER_ADMIN: 'super-admin',
  BUILDING_ADMIN: 'building-admin',
};

export const CLIENT_SLUG_TO_ROLE_ENUM: Record<ClientRoleSlug, RoleType> = {
  customer: 'CUSTOMER',
  vendor: 'VENDOR',
  delivery: 'DELIVERY_PARTNER',
  'super-admin': 'SUPER_ADMIN',
  'building-admin': 'BUILDING_ADMIN',
};

export const VALID_ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PENDING_PAYMENT: ['CONFIRMED', 'FAILED', 'CANCELLED'],
  CONFIRMED: ['ACCEPTED', 'PREPARING', 'CANCELLED', 'REFUND_PENDING'],
  ACCEPTED: ['PREPARING', 'CANCELLED', 'REFUND_PENDING'],
  PREPARING: ['READY_FOR_PICKUP', 'CANCELLED', 'REFUND_PENDING'],
  READY_FOR_PICKUP: ['ASSIGNED_FOR_DELIVERY', 'PICKED_UP', 'CANCELLED'],
  ASSIGNED_FOR_DELIVERY: ['PICKED_UP', 'OUT_FOR_DELIVERY', 'CANCELLED'],
  PICKED_UP: ['OUT_FOR_DELIVERY', 'DELIVERED'],
  OUT_FOR_DELIVERY: ['DELIVERED', 'CANCELLED', 'REFUND_PENDING'],
  DELIVERED: ['REFUND_PENDING'],
  CANCELLED: ['REFUND_PENDING', 'REFUNDED'],
  REFUND_PENDING: ['REFUNDED'],
  REFUNDED: [],
  FAILED: ['PENDING_PAYMENT'],
};

export function canTransitionOrderStatus(
  fromStatus: OrderStatus,
  toStatus: OrderStatus
): boolean {
  if (fromStatus === toStatus) return true;
  return VALID_ORDER_TRANSITIONS[fromStatus]?.includes(toStatus) ?? false;
}

export type CustomerFacingOrderStatus =
  | 'Pending Payment'
  | 'Confirmed'
  | 'Preparing'
  | 'Ready for Pickup'
  | 'Out for Delivery'
  | 'Delivered'
  | 'Cancelled';

export function mapOrderStatusToCustomerLabel(
  status: string
): CustomerFacingOrderStatus {
  const mapping: Record<string, CustomerFacingOrderStatus> = {
    PENDING_PAYMENT: 'Pending Payment',
    CONFIRMED: 'Confirmed',
    ACCEPTED: 'Preparing',
    PREPARING: 'Preparing',
    READY_FOR_PICKUP: 'Ready for Pickup',
    ASSIGNED_FOR_DELIVERY: 'Ready for Pickup',
    PICKED_UP: 'Out for Delivery',
    OUT_FOR_DELIVERY: 'Out for Delivery',
    DELIVERED: 'Delivered',
    CANCELLED: 'Cancelled',
    REFUND_PENDING: 'Cancelled',
    REFUNDED: 'Cancelled',
    FAILED: 'Cancelled',
  };
  return mapping[status] ?? 'Pending Payment';
}
