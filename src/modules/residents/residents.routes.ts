import { Router, type Response } from 'express';
import { z } from 'zod';
import {
  authenticate,
  getPrincipal,
  requireRoles,
} from '@/middleware/authMiddleware';
import { validateBody } from '@/middleware/validateMiddleware';
import {
  BuildingAdminModel,
  BuildingModel,
  ResidentMembershipModel,
} from '@/models';
import { buildingsService } from '@/modules/buildings/buildings.service';
import { notificationsService } from '@/modules/notifications/notifications.service';
import type { AuthenticatedRequest } from '@/types/api';
import { sendCreated, sendSuccess } from '@/utils/apiResponse';
import { asyncHandler } from '@/utils/asyncHandler';
import { NotFoundError } from '@/utils/errors';
import { maskPhoneNumber } from '@/utils/phone';

const residentRequestSchema = z.object({
  buildingId: z.string().min(1),
  flatInfo: z.string().trim().min(2),
  documentNote: z.string().trim().default('Submitted via mobile app'),
  privateDocumentKey: z.string().optional(),
});

const reviewResidentSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
});

export const residentsRouter = Router();

residentsRouter.use(authenticate);

residentsRouter.get(
  '/my-memberships',
  requireRoles('CUSTOMER'),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const memberships = await ResidentMembershipModel.find({
      userId: principal.userId,
    })
      .populate('buildingId', 'name area addressLine')
      .lean();
    sendSuccess(res, memberships, 'Resident memberships fetched');
  })
);

residentsRouter.post(
  '/requests',
  requireRoles('CUSTOMER'),
  validateBody(residentRequestSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof residentRequestSchema>;

    const building = await BuildingModel.findById(body.buildingId).lean();
    if (!building) throw new NotFoundError('Selected building not found');

    const created = await ResidentMembershipModel.findOneAndUpdate(
      { buildingId: building._id, userId: principal.userId },
      {
        $set: {
          fullName: principal.fullName,
          maskedPhone: maskPhoneNumber(principal.phone),
          flatInfo: body.flatInfo,
          documentNote: body.documentNote,
          privateDocumentKey: body.privateDocumentKey,
          status: 'PENDING',
        },
      },
      { upsert: true, new: true }
    );

    const admins = await BuildingAdminModel.find({ buildingId: building._id }).lean();
    for (const admin of admins) {
      await notificationsService.createAndQueue({
        userId: String(admin.userId),
        title: 'New Resident Membership Request',
        body: `${principal.fullName} requested verification for ${body.flatInfo}.`,
        category: 'RESIDENT_REQUEST',
      });
    }

    sendCreated(res, created, 'Residency membership request submitted');
  })
);

residentsRouter.get(
  '/',
  requireRoles('BUILDING_ADMIN'),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const residents = await ResidentMembershipModel.find({
      buildingId: principal.buildingId,
    })
      .sort({ createdAt: -1 })
      .lean();
    sendSuccess(res, residents, 'Building resident requests fetched');
  })
);

residentsRouter.patch(
  '/:membershipId/review',
  requireRoles('BUILDING_ADMIN'),
  validateBody(reviewResidentSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof reviewResidentSchema>;
    const updated = await buildingsService.reviewResidentMembership({
      buildingId: principal.buildingId!,
      membershipId: String(req.params.membershipId),
      reviewerUserId: principal.userId,
      decision: body.decision,
    });
    sendSuccess(res, updated, `Resident membership ${body.decision.toLowerCase()}`);
  })
);
