import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { calculateHaversineKm } from '@/integrations/maps/googleMapsAdapter';
import {
  authenticate,
  getPrincipal,
  requireApprovedPartnerAccount,
  requireRoles,
} from '@/middleware/authMiddleware';
import { validateBody } from '@/middleware/validateMiddleware';
import {
  ShopDocumentModel,
  ShopModel,
  ShopOperatingHourModel,
  VendorModel,
} from '@/models';
import type { AuthenticatedRequest } from '@/types/api';
import {
  buildPaginationMeta,
  parsePaginationQuery,
  sendCreated,
  sendSuccess,
} from '@/utils/apiResponse';
import { asyncHandler } from '@/utils/asyncHandler';
import { ForbiddenError, NotFoundError } from '@/utils/errors';

const updateShopSchema = z.object({
  name: z.string().trim().min(2).optional(),
  description: z.string().trim().max(500).optional(),
  categoriesSummary: z.string().trim().optional(),
  addressLine: z.string().trim().min(4).optional(),
  area: z.string().trim().min(2).optional(),
  city: z.string().trim().optional(),
  pinCode: z.string().trim().optional(),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
  serviceRadiusKm: z.number().min(0.5).max(30).optional(),
  isOpen: z.boolean().optional(),
  logoUrl: z.string().url().optional(),
  coverUrl: z.string().url().optional(),
});

const operatingHoursSchema = z.object({
  hours: z
    .array(
      z.object({
        dayOfWeek: z.number().int().min(0).max(6),
        openTime: z.string().min(4),
        closeTime: z.string().min(4),
        isClosed: z.boolean().default(false),
      })
    )
    .min(1)
    .max(7),
});

const submitDocumentSchema = z.object({
  title: z.string().trim().min(2),
  documentType: z.enum(['FSSAI', 'GST', 'PAN', 'TRADE_LICENSE']),
  referenceNumber: z.string().trim().min(4),
  privateAssetKey: z.string().trim().min(4),
});

export const shopsRouter = Router();

shopsRouter.get(
  '/',
  asyncHandler(async (req: Request, res: Response) => {
    const { page, pageSize, skip, take } = parsePaginationQuery(req.query);
    const lat = req.query.lat !== undefined ? Number(req.query.lat) : undefined;
    const lng = req.query.lng !== undefined ? Number(req.query.lng) : undefined;
    const categoryQuery =
      typeof req.query.category === 'string' ? req.query.category.trim() : '';

    const filter: Record<string, unknown> = {
      approvalStatus: 'APPROVED',
      isSuspended: false,
      deletedAt: { $exists: false },
    };
    if (categoryQuery) {
      filter.categoriesSummary = { $regex: categoryQuery, $options: 'i' };
    }

    const [shops, total] = await Promise.all([
      ShopModel.find(filter).skip(skip).limit(take).lean(),
      ShopModel.countDocuments(filter),
    ]);

    const enrichedShops = shops
      .map((shop) => {
        const distanceKm =
          lat !== undefined && lng !== undefined
            ? calculateHaversineKm(
                { latitude: lat, longitude: lng },
                { latitude: shop.latitude, longitude: shop.longitude }
              )
            : 0.4;
        return {
          ...shop,
          id: String(shop._id),
          distanceKm,
        };
      })
      .sort((first, second) => first.distanceKm - second.distanceKm);

    sendSuccess(
      res,
      enrichedShops,
      'Approved local shops fetched',
      200,
      buildPaginationMeta(page, pageSize, total)
    );
  })
);

shopsRouter.get(
  '/:shopId',
  asyncHandler(async (req: Request, res: Response) => {
    const shop = await ShopModel.findOne({
      _id: req.params.shopId,
      deletedAt: { $exists: false },
    }).lean();
    if (!shop) {
      throw new NotFoundError('Shop not found');
    }

    const operatingHours = await ShopOperatingHourModel.find({ shopId: shop._id })
      .sort({ dayOfWeek: 1 })
      .lean();

    sendSuccess(res, { ...shop, id: String(shop._id), operatingHours }, 'Shop fetched');
  })
);

shopsRouter.get(
  '/:shopId/serviceability',
  asyncHandler(async (req: Request, res: Response) => {
    const shop = await ShopModel.findById(req.params.shopId).lean();
    if (!shop) {
      throw new NotFoundError('Shop not found');
    }

    const lat = Number(req.query.lat ?? shop.latitude);
    const lng = Number(req.query.lng ?? shop.longitude);
    const distanceKm = calculateHaversineKm(
      { latitude: lat, longitude: lng },
      { latitude: shop.latitude, longitude: shop.longitude }
    );

    const serviceable =
      shop.approvalStatus === 'APPROVED' &&
      !shop.isSuspended &&
      distanceKm <= shop.serviceRadiusKm;

    sendSuccess(
      res,
      {
        shopId: String(shop._id),
        distanceKm,
        serviceRadiusKm: shop.serviceRadiusKm,
        serviceable,
      },
      'Shop serviceability checked'
    );
  })
);

shopsRouter.patch(
  '/me/profile',
  authenticate,
  requireRoles('VENDOR'),
  requireApprovedPartnerAccount,
  validateBody(updateShopSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const shop = await ShopModel.findOne({
      vendorId: principal.vendorId,
      deletedAt: { $exists: false },
    });
    if (!shop) throw new NotFoundError('Vendor shop not found');

    const body = req.body as z.infer<typeof updateShopSchema>;
    Object.assign(shop, body);
    await shop.save();

    sendSuccess(res, shop.toObject(), 'Shop profile updated');
  })
);

shopsRouter.put(
  '/me/operating-hours',
  authenticate,
  requireRoles('VENDOR'),
  requireApprovedPartnerAccount,
  validateBody(operatingHoursSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const shop = await ShopModel.findOne({ vendorId: principal.vendorId }).lean();
    if (!shop) throw new NotFoundError('Vendor shop not found');

    const body = req.body as z.infer<typeof operatingHoursSchema>;
    await ShopOperatingHourModel.deleteMany({ shopId: shop._id });
    const inserted = await ShopOperatingHourModel.insertMany(
      body.hours.map((entry) => ({ ...entry, shopId: shop._id }))
    );

    sendSuccess(res, inserted, 'Shop operating hours updated');
  })
);

shopsRouter.post(
  '/me/documents',
  authenticate,
  requireRoles('VENDOR'),
  requireApprovedPartnerAccount,
  validateBody(submitDocumentSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const [vendor, shop] = await Promise.all([
      VendorModel.findById(principal.vendorId),
      ShopModel.findOne({ vendorId: principal.vendorId }),
    ]);

    if (!vendor || !shop) {
      throw new ForbiddenError('Vendor profile required to upload KYC documents');
    }

    const body = req.body as z.infer<typeof submitDocumentSchema>;
    const iconByType: Record<string, string> = {
      FSSAI: 'description',
      GST: 'receipt',
      PAN: 'badge',
      TRADE_LICENSE: 'verified_user',
    };

    const document = await ShopDocumentModel.create({
      shopId: shop._id,
      title: body.title,
      documentType: body.documentType,
      referenceNumber: body.referenceNumber,
      privateAssetKey: body.privateAssetKey,
      iconName: iconByType[body.documentType] ?? 'description',
      status: 'PENDING',
    });

    sendCreated(res, document, 'Verification document submitted for Super Admin review');
  })
);
