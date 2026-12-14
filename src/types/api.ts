import type { Request } from 'express';
import type { AccountStatus, ApprovalStatus, RoleType } from '@/constants/domainRules';

export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface ApiSuccessEnvelope<T> {
  success: true;
  message: string;
  data: T;
  meta?: PaginationMeta | Record<string, unknown>;
  timestamp: string;
}

export interface ApiErrorEnvelope {
  success: false;
  message: string;
  errorCode: string;
  details?: unknown;
  timestamp: string;
}

export interface AuthenticatedPrincipal {
  userId: string;
  phone: string;
  email?: string | null;
  fullName: string;
  roles: RoleType[];
  activeRole: RoleType;
  accountStatus: AccountStatus;
  approvalStatus?: ApprovalStatus;
  customerId?: string;
  vendorId?: string;
  deliveryPartnerId?: string;
  buildingAdminId?: string;
  buildingId?: string;
  adminId?: string;
}

export interface AuthenticatedRequest extends Request {
  principal?: AuthenticatedPrincipal;
  requestId?: string;
}
