import { Router, type Response } from 'express';
import { z } from 'zod';
import { authenticate, getPrincipal } from '@/middleware/authMiddleware';
import { validateBody } from '@/middleware/validateMiddleware';
import { UserModel, UserProfileModel } from '@/models';
import type { AuthenticatedRequest } from '@/types/api';
import { sendSuccess } from '@/utils/apiResponse';
import { asyncHandler } from '@/utils/asyncHandler';
import { extractInitials } from '@/utils/phone';

const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  email: z.string().email().optional(),
  avatarUrl: z.string().url().optional(),
});

const notificationPrefsSchema = z.object({
  pushEnabled: z.boolean().optional(),
  emailEnabled: z.boolean().optional(),
  smsEnabled: z.boolean().optional(),
  whatsappEnabled: z.boolean().optional(),
});

export const usersRouter = Router();

usersRouter.use(authenticate);

usersRouter.get(
  '/me',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const [user, profile] = await Promise.all([
      UserModel.findById(principal.userId).select('-passwordHash').lean(),
      UserProfileModel.findOne({ userId: principal.userId }).lean(),
    ]);
    sendSuccess(res, { user, profile }, 'Profile retrieved');
  })
);

usersRouter.patch(
  '/me',
  validateBody(updateProfileSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof updateProfileSchema>;

    if (body.email) {
      await UserModel.findByIdAndUpdate(principal.userId, {
        $set: { email: body.email.toLowerCase() },
      });
    }

    const profileUpdates: Record<string, unknown> = {};
    if (body.fullName) {
      profileUpdates.fullName = body.fullName;
      profileUpdates.initials = extractInitials(body.fullName);
    }
    if (body.avatarUrl) {
      profileUpdates.avatarUrl = body.avatarUrl;
    }

    const updatedProfile = await UserProfileModel.findOneAndUpdate(
      { userId: principal.userId },
      { $set: profileUpdates },
      { new: true }
    ).lean();

    sendSuccess(res, updatedProfile, 'Profile updated successfully');
  })
);

usersRouter.patch(
  '/me/preferences',
  validateBody(notificationPrefsSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof notificationPrefsSchema>;
    const updatedProfile = await UserProfileModel.findOneAndUpdate(
      { userId: principal.userId },
      { $set: body },
      { new: true }
    ).lean();
    sendSuccess(res, updatedProfile, 'Notification preferences updated');
  })
);
