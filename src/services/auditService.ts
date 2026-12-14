import type { RoleType } from '@/constants/domainRules';
import { AuditLogModel } from '@/models';

export async function recordAuditEvent(params: {
  actorUserId: string;
  actorRole: RoleType;
  action: string;
  resourceType: string;
  resourceId: string;
  details?: Record<string, unknown>;
  ipAddress?: string;
}): Promise<void> {
  await AuditLogModel.create({
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    action: params.action,
    resourceType: params.resourceType,
    resourceId: params.resourceId,
    details: params.details,
    ipAddress: params.ipAddress,
  });
}
