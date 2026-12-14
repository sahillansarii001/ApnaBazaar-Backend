import { Router, type Response } from 'express';
import { z } from 'zod';
import { authenticate, getPrincipal } from '@/middleware/authMiddleware';
import { validateBody } from '@/middleware/validateMiddleware';
import { notificationsService } from '@/modules/notifications/notifications.service';
import type { AuthenticatedRequest } from '@/types/api';
import { sendSuccess } from '@/utils/apiResponse';
import { asyncHandler } from '@/utils/asyncHandler';

const registerDeviceSchema = z.object({
  deviceToken: z.string().trim().min(8),
  platform: z.enum(['android', 'ios', 'web']),
});

export const notificationsRouter = Router();

notificationsRouter.use(authenticate);

notificationsRouter.get(
  '/',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const items = await notificationsService.listForUser(principal.userId);
    sendSuccess(res, items, 'Notifications fetched');
  })
);

notificationsRouter.patch(
  '/:notificationId/read',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const updated = await notificationsService.markAsRead(
      principal.userId,
      String(req.params.notificationId)
    );
    sendSuccess(res, updated, 'Notification marked as read');
  })
);

notificationsRouter.post(
  '/devices',
  validateBody(registerDeviceSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof registerDeviceSchema>;
    const device = await notificationsService.registerDevice(
      principal.userId,
      body.deviceToken,
      body.platform
    );
    sendSuccess(res, device, 'Notification device registered');
  })
);
