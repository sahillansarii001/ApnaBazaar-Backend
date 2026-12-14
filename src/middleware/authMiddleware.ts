import type { NextFunction, Request, Response } from 'express';
import type { ApprovalStatus, RoleType } from '@/constants/domainRules';
import { verifySupabaseOrAppToken } from '@/integrations/supabase/supabaseAuthAdapter';
import {
  AdminModel,
  BuildingAdminModel,
  CustomerModel,
  DeliveryPartnerModel,
  ShopModel,
  UserModel,
  UserProfileModel,
  UserRoleAssignmentModel,
  VendorModel,
} from '@/models';
import type { AuthenticatedPrincipal, AuthenticatedRequest } from '@/types/api';
import { ForbiddenError, UnauthorizedError } from '@/utils/errors';

async function resolvePrincipalFromToken(token: string): Promise<AuthenticatedPrincipal> {
  const claims = await verifySupabaseOrAppToken(token);

  const user =
    claims.provider === 'app'
      ? await UserModel.findOne({ _id: claims.subject, deletedAt: { $exists: false } }).lean()
      : await UserModel.findOne({
          deletedAt: { $exists: false },
          $or: [
            ...(claims.subject ? [{ supabaseAuthId: claims.subject }] : []),
            ...(claims.phone ? [{ phone: claims.phone }] : []),
            ...(claims.email ? [{ email: claims.email }] : []),
          ],
        }).lean();

  if (!user) {
    throw new UnauthorizedError('User session is no longer valid');
  }

  if (user.accountStatus === 'BLOCKED' || user.accountStatus === 'SUSPENDED') {
    throw new ForbiddenError(
      `Account is ${user.accountStatus.toLowerCase()}. Contact platform support.`
    );
  }

  const [roleRows, profile, customer, vendor, partner, buildingAdmin, admin] =
    await Promise.all([
      UserRoleAssignmentModel.find({ userId: user._id, isActive: true }).lean(),
      UserProfileModel.findOne({ userId: user._id }).lean(),
      CustomerModel.findOne({ userId: user._id }).lean(),
      VendorModel.findOne({ userId: user._id }).lean(),
      DeliveryPartnerModel.findOne({ userId: user._id }).lean(),
      BuildingAdminModel.findOne({ userId: user._id }).lean(),
      AdminModel.findOne({ userId: user._id }).lean(),
    ]);

  const assignedRoles: RoleType[] =
    roleRows.length > 0 ? roleRows.map((row) => row.role) : [user.primaryRole];

  const claimedRole = claims.activeRoleClaim as RoleType | undefined;
  const activeRole: RoleType =
    claimedRole && assignedRoles.includes(claimedRole) ? claimedRole : user.primaryRole;

  let approvalStatus: ApprovalStatus | undefined;
  if (activeRole === 'VENDOR' && vendor) {
    const ownedShop = await ShopModel.findOne({
      vendorId: vendor._id,
      deletedAt: { $exists: false },
    })
      .select('approvalStatus isSuspended')
      .lean();
    approvalStatus = ownedShop?.isSuspended
      ? 'REJECTED'
      : (ownedShop?.approvalStatus ?? vendor.approvalStatus);
  } else if (activeRole === 'DELIVERY_PARTNER' && partner) {
    approvalStatus = partner.verificationStatus;
  }

  return {
    userId: String(user._id),
    phone: user.phone,
    email: user.email,
    fullName: profile?.fullName ?? 'Apna Bazaar User',
    roles: assignedRoles,
    activeRole,
    accountStatus: user.accountStatus,
    approvalStatus,
    customerId: customer ? String(customer._id) : undefined,
    vendorId: vendor ? String(vendor._id) : undefined,
    deliveryPartnerId: partner ? String(partner._id) : undefined,
    buildingAdminId: buildingAdmin ? String(buildingAdmin._id) : undefined,
    buildingId: buildingAdmin ? String(buildingAdmin.buildingId) : undefined,
    adminId: admin ? String(admin._id) : undefined,
  };
}

export async function resolveSocketPrincipal(token: string): Promise<AuthenticatedPrincipal> {
  return resolvePrincipalFromToken(token);
}

export function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    next(new UnauthorizedError('Missing Bearer authentication token'));
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    next(new UnauthorizedError('Empty authentication token'));
    return;
  }

  resolvePrincipalFromToken(token)
    .then((principal) => {
      (req as AuthenticatedRequest).principal = principal;
      next();
    })
    .catch((error) => {
      if (error instanceof ForbiddenError || error instanceof UnauthorizedError) {
        next(error);
        return;
      }
      next(new UnauthorizedError('Invalid or expired authentication token'));
    });
}

export function optionalAuthenticate(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    next();
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    next();
    return;
  }

  resolvePrincipalFromToken(token)
    .then((principal) => {
      (req as AuthenticatedRequest).principal = principal;
      next();
    })
    .catch(() => {
      next();
    });
}

export function requireRoles(...allowedRoles: RoleType[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const principal = (req as AuthenticatedRequest).principal;
    if (!principal) {
      next(new UnauthorizedError('Authentication required'));
      return;
    }

    const hasAssignedRole = allowedRoles.some(
      (role) => principal.roles.includes(role) && principal.activeRole === role
    );

    if (!hasAssignedRole) {
      next(
        new ForbiddenError(
          `Access restricted to roles: ${allowedRoles.join(', ')}`
        )
      );
      return;
    }

    next();
  };
}

export function requireApprovedPartnerAccount(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  const principal = getPrincipal(req);
  if (
    (principal.activeRole === 'VENDOR' ||
      principal.activeRole === 'DELIVERY_PARTNER') &&
    principal.approvalStatus !== 'APPROVED'
  ) {
    const roleLabel =
      principal.activeRole === 'VENDOR' ? 'Vendor shop' : 'Delivery partner';
    const message =
      principal.approvalStatus === 'REJECTED'
        ? `${roleLabel} application was rejected by Super Admin.`
        : principal.approvalStatus === 'DOCS_REQUESTED'
          ? `${roleLabel} verification requires updated documents before Super Admin approval.`
          : `${roleLabel} account cannot be used until Super Admin approves your application.`;
    next(new ForbiddenError(message));
    return;
  }
  next();
}

export function getPrincipal(req: Request): AuthenticatedPrincipal {
  const principal = (req as AuthenticatedRequest).principal;
  if (!principal) {
    throw new UnauthorizedError('Authenticated principal missing on request context');
  }
  return principal;
}
