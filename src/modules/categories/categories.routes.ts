import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { authenticate, requireRoles } from '@/middleware/authMiddleware';
import { validateBody } from '@/middleware/validateMiddleware';
import { CategoryModel } from '@/models';
import { sendCreated, sendSuccess } from '@/utils/apiResponse';
import { asyncHandler } from '@/utils/asyncHandler';

const createCategorySchema = z.object({
  slug: z.string().trim().min(2).toLowerCase(),
  name: z.string().trim().min(2),
  iconName: z.string().trim().default('category'),
  imageUrl: z.string().url().optional(),
  displayOrder: z.number().int().optional(),
});

export const categoriesRouter = Router();

categoriesRouter.get(
  '/',
  asyncHandler(async (_req: Request, res: Response) => {
    const categories = await CategoryModel.find({ isActive: true })
      .sort({ displayOrder: 1 })
      .lean();
    sendSuccess(res, categories, 'Categories fetched');
  })
);

categoriesRouter.post(
  '/',
  authenticate,
  requireRoles('SUPER_ADMIN'),
  validateBody(createCategorySchema),
  asyncHandler(async (req: Request, res: Response) => {
    const body = req.body as z.infer<typeof createCategorySchema>;
    const category = await CategoryModel.create(body);
    sendCreated(res, category, 'Category created');
  })
);
