import { Router, type Response } from 'express';
import {
  authenticate,
  requireRoles,
} from '@/middleware/authMiddleware';
import { adminService } from '@/modules/admin/admin.service';
import type { AuthenticatedRequest } from '@/types/api';
import { sendSuccess } from '@/utils/apiResponse';
import { asyncHandler } from '@/utils/asyncHandler';

export const analyticsRouter = Router();

analyticsRouter.use(authenticate, requireRoles('SUPER_ADMIN'));

analyticsRouter.get(
  '/overview',
  asyncHandler(async (_req: AuthenticatedRequest, res: Response) => {
    const overview = await adminService.getPlatformOverview();
    sendSuccess(
      res,
      {
        stats: overview.platformStats,
        gmvBars: overview.gmvBars,
        topShops: overview.topShops,
      },
      'Analytics overview fetched'
    );
  })
);
