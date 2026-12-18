import { Router, type Request, type Response } from 'express';
import multer from 'multer';
import {
  buildSignedPrivateAssetUrl,
  uploadAssetBuffer,
} from '@/integrations/cloudinary/cloudinaryAdapter';
import {
  authenticate,
  getPrincipal,
  requireRoles,
} from '@/middleware/authMiddleware';
import { ShopDocumentModel, ShopModel } from '@/models';
import type { AuthenticatedRequest } from '@/types/api';
import { sendCreated, sendSuccess } from '@/utils/apiResponse';
import { asyncHandler } from '@/utils/asyncHandler';
import { BadRequestError, ForbiddenError, NotFoundError } from '@/utils/errors';

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, callback) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      callback(new BadRequestError('Unsupported file format. Upload JPG, PNG, WebP, or PDF.'));
      return;
    }
    callback(null, true);
  },
});

export const uploadsRouter = Router();

uploadsRouter.use(authenticate);

uploadsRouter.post(
  '/media',
  uploadMiddleware.single('file'),
  asyncHandler(async (req: Request, res: Response) => {
    const file = req.file;
    if (!file) {
      throw new BadRequestError('File upload field "file" is required');
    }

    const folderInput = typeof req.body?.folder === 'string' ? req.body.folder : 'products';
    const allowedFolders = new Set(['products', 'shops', 'avatars', 'buildings']);
    const targetFolder = allowedFolders.has(folderInput) ? folderInput : 'products';

    const uploaded = await uploadAssetBuffer({
      buffer: file.buffer,
      folder: targetFolder,
      isPrivate: false,
      originalFilename: file.originalname,
    });

    sendCreated(res, uploaded, 'Media uploaded successfully');
  })
);

uploadsRouter.post(
  '/kyc-document',
  requireRoles('VENDOR', 'DELIVERY_PARTNER', 'BUILDING_ADMIN'),
  uploadMiddleware.single('file'),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const file = req.file;
    if (!file) {
      throw new BadRequestError('Verification document file is required');
    }

    const uploaded = await uploadAssetBuffer({
      buffer: file.buffer,
      folder: 'private-kyc',
      isPrivate: true,
      originalFilename: file.originalname,
    });

    sendCreated(
      res,
      {
        privateAssetKey: uploaded.assetKey,
        provider: uploaded.provider,
        isPrivate: true,
      },
      'Private KYC document uploaded securely'
    );
  })
);

uploadsRouter.get(
  '/kyc-document/:documentId/signed-url',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const shopDoc = await ShopDocumentModel.findById(req.params.documentId).lean();
    if (!shopDoc) {
      throw new NotFoundError('Verification document not found');
    }

    if (principal.activeRole !== 'SUPER_ADMIN') {
      const shop = await ShopModel.findById(shopDoc.shopId).lean();
      if (!shop || !principal.vendorId || String(shop.vendorId) !== principal.vendorId) {
        throw new ForbiddenError('Not authorized to access this verification document');
      }
    }

    const signedUrl = buildSignedPrivateAssetUrl(shopDoc.privateAssetKey);
    sendSuccess(res, { signedUrl, expiresInSeconds: 300 }, 'Signed private URL issued');
  })
);
