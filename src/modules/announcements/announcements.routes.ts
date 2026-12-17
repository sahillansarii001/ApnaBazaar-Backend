import { Router, type Response } from 'express';
import { z } from 'zod';
import {
  authenticate,
  getPrincipal,
  requireRoles,
} from '@/middleware/authMiddleware';
import { validateBody } from '@/middleware/validateMiddleware';
import { AnnouncementModel, ResidentMembershipModel } from '@/models';
import { buildingsService } from '@/modules/buildings/buildings.service';
import { notificationsService } from '@/modules/notifications/notifications.service';
import type { AuthenticatedRequest } from '@/types/api';
import { sendCreated, sendSuccess } from '@/utils/apiResponse';
import { asyncHandler } from '@/utils/asyncHandler';
import { NotFoundError } from '@/utils/errors';

const createAnnouncementSchema = z.object({
  category: z.string().trim().min(2),
  title: z.string().trim().min(3),
  body: z.string().trim().min(5),
});

const updateAnnouncementSchema = z.object({
  title: z.string().trim().min(3).optional(),
  body: z.string().trim().min(5).optional(),
});

export const announcementsRouter = Router();

announcementsRouter.use(authenticate);

announcementsRouter.get(
  '/',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    let targetBuildingIds: string[] = [];

    if (principal.activeRole === 'BUILDING_ADMIN' && principal.buildingId) {
      targetBuildingIds = [principal.buildingId];
    } else if (principal.activeRole !== 'SUPER_ADMIN') {
      const memberships = await ResidentMembershipModel.find({
        userId: principal.userId,
        status: 'APPROVED',
      }).lean();
      targetBuildingIds = memberships.map((m) => String(m.buildingId));
      if (targetBuildingIds.length === 0) {
        sendSuccess(res, [], 'Announcements fetched');
        return;
      }
    }

    const announcements = await AnnouncementModel.find({
      ...(targetBuildingIds.length > 0
        ? { buildingId: { $in: targetBuildingIds } }
        : {}),
      deletedAt: { $exists: false },
    })
      .sort({ createdAt: -1 })
      .limit(30)
      .lean();

    sendSuccess(res, announcements, 'Announcements fetched');
  })
);

announcementsRouter.post(
  '/',
  requireRoles('BUILDING_ADMIN'),
  validateBody(createAnnouncementSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof createAnnouncementSchema>;
    const normalizedCategory = buildingsService.validateAnnouncementCategory(
      body.category
    );

    const verifiedResidents = await ResidentMembershipModel.find({
      buildingId: principal.buildingId,
      status: 'APPROVED',
    }).lean();

    const created = await AnnouncementModel.create({
      buildingId: principal.buildingId,
      authorUserId: principal.userId,
      category: normalizedCategory,
      title: body.title,
      body: body.body,
      recipientCount: Math.max(verifiedResidents.length, 1),
    });

    for (const resident of verifiedResidents) {
      await notificationsService.createAndQueue({
        userId: String(resident.userId),
        title: `Building Notice: ${body.title}`,
        body: body.body,
        category: 'BUILDING_ANNOUNCEMENT',
      });
    }

    sendCreated(
      res,
      {
        id: String(created._id),
        category: body.category,
        timestampLabel: 'Just now',
        title: created.title,
        body: created.body,
        recipientCount: created.recipientCount,
      },
      'Announcement published'
    );
  })
);

announcementsRouter.patch(
  '/:announcementId',
  requireRoles('BUILDING_ADMIN'),
  validateBody(updateAnnouncementSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof updateAnnouncementSchema>;
    const updated = await AnnouncementModel.findOneAndUpdate(
      {
        _id: req.params.announcementId,
        buildingId: principal.buildingId,
        deletedAt: { $exists: false },
      },
      { $set: body },
      { new: true }
    ).lean();

    if (!updated) throw new NotFoundError('Announcement not found');
    sendSuccess(res, updated, 'Announcement updated');
  })
);

announcementsRouter.delete(
  '/:announcementId',
  requireRoles('BUILDING_ADMIN'),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const deleted = await AnnouncementModel.findOneAndUpdate(
      {
        _id: req.params.announcementId,
        buildingId: principal.buildingId,
      },
      { $set: { deletedAt: new Date() } },
      { new: true }
    ).lean();
    if (!deleted) throw new NotFoundError('Announcement not found');
    sendSuccess(res, deleted, 'Announcement removed');
  })
);
