import { Router, type Response } from 'express';
import { z } from 'zod';
import {
  authenticate,
  getPrincipal,
  optionalAuthenticate,
  requireRoles,
} from '@/middleware/authMiddleware';
import { validateBody } from '@/middleware/validateMiddleware';
import { customersService } from '@/modules/customers/customers.service';
import type { AuthenticatedRequest } from '@/types/api';
import { sendCreated, sendSuccess } from '@/utils/apiResponse';
import { asyncHandler } from '@/utils/asyncHandler';

const addressSchema = z.object({
  label: z.string().trim().max(40).optional(),
  name: z.string().trim().min(2),
  phoneNumber: z.string().trim().min(10),
  buildingName: z.string().trim().min(2),
  flatNumber: z.string().trim().min(1),
  street: z.string().trim().min(2),
  area: z.string().trim().min(2),
  city: z.string().trim().min(2),
  state: z.string().trim().optional(),
  pinCode: z.string().trim().min(5).max(10),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
  deliveryInstructions: z.string().trim().max(240).optional(),
  isDefault: z.boolean().optional(),
});

const updateAddressSchema = addressSchema.partial();

export const customersRouter = Router();

customersRouter.get(
  '/catalog',
  optionalAuthenticate,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const catalog = await customersService.getCatalogSnapshot(req.principal?.userId);
    sendSuccess(res, catalog, 'Customer catalog fetched');
  })
);

customersRouter.get(
  '/maps/geocode',
  asyncHandler(async (req, res: Response) => {
    const queryAddress = String(req.query.address ?? '').trim();
    const result = await customersService.geocodeAddress(queryAddress || 'Indiranagar, Bengaluru');
    sendSuccess(res, result, 'Address geocoded');
  })
);

customersRouter.get(
  '/maps/reverse-geocode',
  asyncHandler(async (req, res: Response) => {
    const latitude = Number(req.query.lat ?? 12.9716);
    const longitude = Number(req.query.lng ?? 77.6412);
    const result = await customersService.reverseGeocode({ latitude, longitude });
    sendSuccess(res, result, 'Coordinates reverse-geocoded');
  })
);

customersRouter.get(
  '/maps/pincode',
  asyncHandler(async (req, res: Response) => {
    const pinCode = String(req.query.pinCode ?? '').trim();
    const result = await customersService.lookupPinCode(pinCode);
    sendSuccess(res, result, 'PIN code details fetched');
  })
);

customersRouter.get(
  '/maps/serviceability',
  asyncHandler(async (req, res: Response) => {
    const result = await customersService.checkLocationServiceability({
      latitude: req.query.lat !== undefined ? Number(req.query.lat) : undefined,
      longitude: req.query.lng !== undefined ? Number(req.query.lng) : undefined,
      pinCode: typeof req.query.pinCode === 'string' ? req.query.pinCode : undefined,
      address: typeof req.query.address === 'string' ? req.query.address : undefined,
    });
    sendSuccess(res, result, 'Serviceability checked');
  })
);

customersRouter.use(authenticate, requireRoles('CUSTOMER'));

customersRouter.get(
  '/profile',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const profile = await customersService.getCustomerProfile(
      principal.customerId!,
      principal.userId
    );
    sendSuccess(res, profile, 'Customer profile fetched');
  })
);

customersRouter.get(
  '/addresses',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const addresses = await customersService.listAddresses(principal.customerId!);
    sendSuccess(res, addresses, 'Addresses fetched');
  })
);

customersRouter.post(
  '/addresses',
  validateBody(addressSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof addressSchema>;
    const created = await customersService.createAddress(principal.customerId!, body);
    sendCreated(res, created, 'Address added');
  })
);

customersRouter.patch(
  '/addresses/:addressId',
  validateBody(updateAddressSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof updateAddressSchema>;
    const updated = await customersService.updateAddress(
      principal.customerId!,
      String(req.params.addressId),
      body
    );
    sendSuccess(res, updated, 'Address updated');
  })
);

customersRouter.delete(
  '/addresses/:addressId',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const deleted = await customersService.deleteAddress(
      principal.customerId!,
      String(req.params.addressId)
    );
    sendSuccess(res, deleted, 'Address deleted');
  })
);

customersRouter.patch(
  '/addresses/:addressId/default',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const updated = await customersService.setDefaultAddress(
      principal.customerId!,
      String(req.params.addressId)
    );
    sendSuccess(res, updated, 'Default address updated');
  })
);

customersRouter.get(
  '/wishlist',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const wishlist = await customersService.listWishlist(principal.customerId!);
    sendSuccess(res, wishlist, 'Wishlist fetched');
  })
);

customersRouter.post(
  '/wishlist/:productId',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const item = await customersService.addToWishlist(
      principal.customerId!,
      String(req.params.productId)
    );
    sendCreated(res, item, 'Added to wishlist');
  })
);

customersRouter.delete(
  '/wishlist/:productId',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const outcome = await customersService.removeFromWishlist(
      principal.customerId!,
      String(req.params.productId)
    );
    sendSuccess(res, outcome, 'Removed from wishlist');
  })
);
