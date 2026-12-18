import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  authenticate,
  getPrincipal,
  optionalAuthenticate,
  requireApprovedPartnerAccount,
  requireRoles,
} from '@/middleware/authMiddleware';
import { validateBody } from '@/middleware/validateMiddleware';
import { ProductModel, RecentlyViewedProductModel } from '@/models';
import { productsService } from '@/modules/products/products.service';
import type { AuthenticatedRequest } from '@/types/api';
import {
  buildPaginationMeta,
  parsePaginationQuery,
  sendCreated,
  sendSuccess,
} from '@/utils/apiResponse';
import { asyncHandler } from '@/utils/asyncHandler';

const createProductSchema = z.object({
  name: z.string().trim().min(2),
  category: z.string().trim().min(2),
  brand: z.string().trim().optional(),
  description: z.string().trim().optional(),
  packSize: z.string().trim().min(1),
  price: z.number().positive(),
  mrp: z.number().positive().optional(),
  stockCount: z.number().int().min(0),
  stockUnit: z.string().trim().min(1),
  imageUrl: z.string().trim().optional(),
  groupTargetQuantity: z.number().int().min(1).max(500).optional(),
  groupDiscountPercent: z.number().min(0).max(100).optional(),
});

const updateProductSchema = z.object({
  price: z.number().positive().optional(),
  stockCount: z.number().int().min(0).optional(),
  isActive: z.boolean().optional(),
  imageUrl: z.string().trim().optional(),
  groupTargetQuantity: z.number().int().min(1).max(500).optional(),
  groupDiscountPercent: z.number().min(0).max(100).optional(),
});

export const productsRouter = Router();

productsRouter.get(
  '/',
  asyncHandler(async (req: Request, res: Response) => {
    const { page, pageSize, skip, take } = parsePaginationQuery(req.query);
    const { items, total } = await productsService.listProducts({
      search: typeof req.query.search === 'string' ? req.query.search.trim() : undefined,
      category: typeof req.query.category === 'string' ? req.query.category.trim() : undefined,
      shopId: typeof req.query.shopId === 'string' ? req.query.shopId.trim() : undefined,
      brand: typeof req.query.brand === 'string' ? req.query.brand.trim() : undefined,
      popular: req.query.popular === 'true',
      sort: typeof req.query.sort === 'string' ? req.query.sort : undefined,
      skip,
      take,
    });
    sendSuccess(
      res,
      items,
      'Products fetched',
      200,
      buildPaginationMeta(page, pageSize, total)
    );
  })
);

productsRouter.get(
  '/recently-viewed',
  authenticate,
  requireRoles('CUSTOMER'),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const records = await RecentlyViewedProductModel.find({
      customerId: principal.customerId,
    })
      .sort({ viewedAt: -1 })
      .limit(12)
      .populate('productId')
      .lean();
    sendSuccess(res, records, 'Recently viewed products fetched');
  })
);

productsRouter.get(
  '/recommendations',
  asyncHandler(async (_req: Request, res: Response) => {
    const recommended = await ProductModel.find({
      isActive: true,
      deletedAt: { $exists: false },
    })
      .sort({ isFeaturedPopular: -1, discountPercent: -1 })
      .limit(8)
      .lean();
    sendSuccess(res, recommended, 'Product recommendations fetched');
  })
);

productsRouter.get(
  '/:productId',
  optionalAuthenticate,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const product = await productsService.getProductDetails(
      String(req.params.productId),
      req.principal?.customerId
    );
    sendSuccess(res, product, 'Product details fetched');
  })
);

productsRouter.post(
  '/',
  authenticate,
  requireRoles('VENDOR'),
  requireApprovedPartnerAccount,
  validateBody(createProductSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof createProductSchema>;
    const created = await productsService.createVendorProduct({
      vendorId: principal.vendorId!,
      actorUserId: principal.userId,
      ...body,
    });
    sendCreated(res, created, 'Product listed successfully');
  })
);

productsRouter.patch(
  '/:productId',
  authenticate,
  requireRoles('VENDOR'),
  requireApprovedPartnerAccount,
  validateBody(updateProductSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof updateProductSchema>;
    const updated = await productsService.updateVendorProduct({
      vendorId: principal.vendorId!,
      actorUserId: principal.userId,
      productId: String(req.params.productId),
      ...body,
    });
    sendSuccess(res, updated, 'Product updated successfully');
  })
);

productsRouter.delete(
  '/:productId',
  authenticate,
  requireRoles('VENDOR'),
  requireApprovedPartnerAccount,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const archived = await productsService.archiveVendorProduct(
      principal.vendorId!,
      String(req.params.productId)
    );
    sendSuccess(res, archived, 'Product archived');
  })
);
