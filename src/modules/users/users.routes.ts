import { Router, type Response } from 'express';
import { z } from 'zod';
import { authenticate, getPrincipal } from '@/middleware/authMiddleware';
import { validateBody } from '@/middleware/validateMiddleware';
import { UserModel, UserProfileModel } from '@/models';
import { authService } from '@/modules/auth/auth.service';
import {
  profileDetailsUpdateSchema,
  updateAccountProfileDetails,
} from '@/services/userProfileService';
import type { AuthenticatedRequest } from '@/types/api';
import { sendSuccess } from '@/utils/apiResponse';
import { asyncHandler } from '@/utils/asyncHandler';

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
  validateBody(profileDetailsUpdateSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof profileDetailsUpdateSchema>;
    await updateAccountProfileDetails({
      ...body,
      targetUserId: principal.userId,
      actorUserId: principal.userId,
      actorRole: principal.activeRole,
      auditAction: 'USER_SELF_PROFILE_UPDATED',
    });

    const token = req.headers.authorization?.slice('Bearer '.length).trim() ?? '';
    const updatedSession = await authService.getSessionSummary(
      principal.userId,
      principal.activeRole,
      token
    );
    sendSuccess(res, updatedSession, 'Profile updated successfully');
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
