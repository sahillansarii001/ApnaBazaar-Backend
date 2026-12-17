import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { authenticate, requireRoles } from '@/middleware/authMiddleware';
import { validateBody } from '@/middleware/validateMiddleware';
import { CategoryModel } from '@/models';
import { sendCreated, sendSuccess } from '@/utils/apiResponse';
import { asyncHandler } from '@/utils/asyncHandler';

const createCategorySchema = z.object({
  name: z.string().trim().min(2),
  slug: z.string().trim().min(2).toLowerCase().optional(),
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
  requireRoles('SUPER_ADMIN', 'VENDOR'),
  validateBody(createCategorySchema),
  asyncHandler(async (req: Request, res: Response) => {
    const body = req.body as z.infer<typeof createCategorySchema>;
    const slug = body.slug || body.name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-');
    const existing = await CategoryModel.findOne({ slug }).lean();
    if (existing) {
      sendSuccess(res, existing, 'Category already exists');
      return;
    }
    const category = await CategoryModel.create({
      ...body,
      slug,
    });
    sendCreated(res, category, 'Category created');
  })
);
