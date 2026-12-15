import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  authenticate,
  getPrincipal,
  requireRoles,
} from '@/middleware/authMiddleware';
import { validateBody } from '@/middleware/validateMiddleware';
import { buildingsService } from '@/modules/buildings/buildings.service';
import type { AuthenticatedRequest } from '@/types/api';
import { sendCreated, sendSuccess } from '@/utils/apiResponse';
import { asyncHandler } from '@/utils/asyncHandler';

const addFloorSchema = z.object({
  name: z.string().trim().min(2),
});

const addFlatSchema = z.object({
  flatNumber: z.string().trim().min(1),
  residentName: z.string().trim().optional(),
  occupancyType: z.enum(['Owner', 'Renter', 'Vacant']).optional(),
  phone: z.string().trim().optional(),
});

const updateProfileSchema = z.object({
  buildingName: z.string().trim().min(2).optional(),
  address: z.string().trim().min(4).optional(),
  gateInstructions: z.string().trim().optional(),
});

export const buildingsRouter = Router();

buildingsRouter.get(
  '/',
  asyncHandler(async (_req: Request, res: Response) => {
    const buildings = await buildingsService.listPublicBuildings();
    sendSuccess(res, buildings, 'Verified buildings fetched');
  })
);

buildingsRouter.use(authenticate, requireRoles('BUILDING_ADMIN'));

buildingsRouter.get(
  '/me/dashboard',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const snapshot = await buildingsService.getDashboardSnapshot(
      principal.buildingId!,
      principal.userId
    );
    sendSuccess(res, snapshot, 'Building dashboard fetched');
  })
);

buildingsRouter.patch(
  '/me/profile',
  validateBody(updateProfileSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof updateProfileSchema>;
    const updated = await buildingsService.updateBuildingProfile(
      principal.buildingId!,
      body
    );
    sendSuccess(res, updated, 'Building profile updated');
  })
);

buildingsRouter.post(
  '/me/floors',
  validateBody(addFloorSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof addFloorSchema>;
    const floor = await buildingsService.addFloor(principal.buildingId!, body.name);
    sendCreated(res, floor, 'Floor created');
  })
);

buildingsRouter.post(
  '/me/floors/:floorId/flats',
  validateBody(addFlatSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof addFlatSchema>;
    const flat = await buildingsService.addFlat(
      principal.buildingId!,
      String(req.params.floorId),
      body
    );
    sendCreated(res, flat, 'Flat created');
  })
);

buildingsRouter.patch(
  '/me/slots/:slotId/toggle',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const slot = await buildingsService.toggleDeliverySlot(
      principal.buildingId!,
      String(req.params.slotId)
    );
    sendSuccess(res, slot, 'Delivery window toggled');
  })
);
