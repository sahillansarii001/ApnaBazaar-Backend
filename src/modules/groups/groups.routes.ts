import { Router, type Response } from 'express';
import { z } from 'zod';
import {
  authenticate,
  getPrincipal,
  optionalAuthenticate,
  requireApprovedPartnerAccount,
  requireRoles,
} from '@/middleware/authMiddleware';
import { validateBody } from '@/middleware/validateMiddleware';
import { GroupCampaignModel, GroupDiscountTierModel } from '@/models';
import { groupsService } from '@/modules/groups/groups.service';
import type { AuthenticatedRequest } from '@/types/api';
import { sendCreated, sendSuccess } from '@/utils/apiResponse';
import { asyncHandler } from '@/utils/asyncHandler';

const createGroupDealSchema = z.object({
  productId: z.string().min(1),
  shopId: z.string().optional(),
  targetQuantity: z.number().int().min(10).max(500),
  initialQuantity: z.number().int().min(1).max(100),
  buildingName: z.string().trim().min(2),
  deadlineHours: z.number().min(0.1).max(168).optional(),
  fundingSource: z.enum(['VENDOR', 'PLATFORM_COFUNDED']).optional(),
  shortfallPolicy: z
    .enum(['CANCEL_AND_REFUND', 'OFFER_REGULAR_WITH_CONSENT'])
    .optional(),
  flatLabel: z.string().trim().optional(),
  tiers: z
    .array(
      z.object({
        rangeLabel: z.string().min(1),
        minQuantity: z.number().int().min(1),
        maxQuantity: z.number().int().optional(),
        pricePerUnit: z.number().positive(),
      })
    )
    .optional(),
});

const joinGroupDealSchema = z.object({
  quantity: z.number().int().min(1).max(200),
  flatLabel: z.string().trim().optional(),
});

export const groupsRouter = Router();

groupsRouter.get(
  '/',
  optionalAuthenticate,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const buildingAdminBuildingId =
      req.principal?.activeRole === 'BUILDING_ADMIN' && req.query.mine === 'true'
        ? req.principal.buildingId
        : undefined;
    const deals = await groupsService.listCampaigns({
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      shopId: typeof req.query.shopId === 'string' ? req.query.shopId : undefined,
      buildingId: buildingAdminBuildingId,
      currentUserId: req.principal?.userId,
    });
    sendSuccess(res, deals, 'Group deals fetched');
  })
);

groupsRouter.get(
  '/history',
  authenticate,
  asyncHandler(async (_req: AuthenticatedRequest, res: Response) => {
    const pastCampaigns = await GroupCampaignModel.find({
      status: { $in: ['COMPLETED', 'EXPIRED_SHORTFALL', 'CANCELLED'] },
    })
      .sort({ updatedAt: -1 })
      .limit(30)
      .lean();
    sendSuccess(res, pastCampaigns, 'Group campaign history fetched');
  })
);

groupsRouter.get(
  '/:dealId',
  optionalAuthenticate,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const deal = await groupsService.serializeCampaign(
      String(req.params.dealId),
      req.principal?.userId
    );
    sendSuccess(res, deal, 'Group deal details fetched');
  })
);

groupsRouter.get(
  '/:dealId/tiers',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const tiers = await GroupDiscountTierModel.find({
      campaignId: req.params.dealId,
    })
      .sort({ minQuantity: 1 })
      .lean();
    sendSuccess(res, tiers, 'Discount tiers fetched');
  })
);

groupsRouter.get(
  '/:dealId/participants',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const deal = await groupsService.serializeCampaign(
      String(req.params.dealId),
      req.principal?.userId
    );
    sendSuccess(res, deal.participants, 'Participants fetched');
  })
);

groupsRouter.get(
  '/:dealId/share',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const sharePayload = await groupsService.getShareInvitation(
      String(req.params.dealId)
    );
    sendSuccess(res, sharePayload, 'Shareable group invite generated');
  })
);

groupsRouter.post(
  '/',
  authenticate,
  requireRoles('CUSTOMER', 'VENDOR', 'SUPER_ADMIN'),
  validateBody(createGroupDealSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof createGroupDealSchema>;
    const created = await groupsService.createCampaign({
      creatorUserId: principal.userId,
      ...body,
      ...(principal.activeRole === 'BUILDING_ADMIN' && principal.buildingId
        ? { creatorBuildingId: principal.buildingId }
        : {}),
    });
    sendCreated(res, created, 'Group campaign launched');
  })
);

groupsRouter.post(
  '/:dealId/join',
  authenticate,
  requireRoles('CUSTOMER'),
  validateBody(joinGroupDealSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof joinGroupDealSchema>;
    const updated = await groupsService.joinOrUpdateContribution({
      campaignId: String(req.params.dealId),
      userId: principal.userId,
      quantity: body.quantity,
      flatLabel: body.flatLabel,
    });
    sendSuccess(res, updated, 'Joined group campaign');
  })
);

groupsRouter.patch(
  '/:dealId/contribution',
  authenticate,
  requireRoles('CUSTOMER'),
  validateBody(joinGroupDealSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof joinGroupDealSchema>;
    const updated = await groupsService.joinOrUpdateContribution({
      campaignId: String(req.params.dealId),
      userId: principal.userId,
      quantity: body.quantity,
      flatLabel: body.flatLabel,
      replaceExisting: true,
    });
    sendSuccess(res, updated, 'Group contribution updated');
  })
);

groupsRouter.post(
  '/:dealId/done',
  authenticate,
  requireRoles('CUSTOMER'),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const updated = await groupsService.markParticipantDone(
      String(req.params.dealId),
      principal.userId
    );
    sendSuccess(res, updated, 'Resident finished adding items');
  })
);

groupsRouter.delete(
  '/:dealId/leave',
  authenticate,
  requireRoles('CUSTOMER'),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const updated = await groupsService.leaveGroupCampaign(
      String(req.params.dealId),
      principal.userId
    );
    sendSuccess(res, updated, 'Left group campaign');
  })
);

groupsRouter.post(
  '/:dealId/place-order',
  authenticate,
  requireRoles('BUILDING_ADMIN', 'SUPER_ADMIN'),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const result = await groupsService.placeConsolidatedGroupOrder(
      String(req.params.dealId),
      principal.userId,
      { activeRole: principal.activeRole, buildingId: principal.buildingId }
    );
    sendSuccess(res, result, 'Consolidated group order submitted to vendor');
  })
);

groupsRouter.post(
  '/:dealId/consent',
  authenticate,
  requireRoles('CUSTOMER'),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const updated = await groupsService.acceptRegularPriceConsent(
      String(req.params.dealId),
      principal.userId
    );
    sendSuccess(res, updated, 'Regular price consent recorded');
  })
);

groupsRouter.post(
  '/:dealId/complete',
  authenticate,
  requireRoles('VENDOR', 'SUPER_ADMIN'),
  requireApprovedPartnerAccount,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const result = await groupsService.completeCampaign(
      String(req.params.dealId),
      principal.userId,
      { enforceVendorOwnership: principal.activeRole === 'VENDOR' }
    );
    sendSuccess(res, result, 'Group campaign completed');
  })
);

groupsRouter.post(
  '/:dealId/cancel',
  authenticate,
  requireRoles('CUSTOMER', 'VENDOR', 'SUPER_ADMIN'),
  requireApprovedPartnerAccount,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const result = await groupsService.cancelCampaign(
      String(req.params.dealId),
      principal.userId
    );
    sendSuccess(res, result, 'Group campaign cancelled');
  })
);
