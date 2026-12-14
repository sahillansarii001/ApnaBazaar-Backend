import { Router, type Response } from 'express';
import { z } from 'zod';
import {
  authenticate,
  getPrincipal,
  requireRoles,
} from '@/middleware/authMiddleware';
import { validateBody } from '@/middleware/validateMiddleware';
import { cartService } from '@/modules/cart/cart.service';
import type { AuthenticatedRequest } from '@/types/api';
import { sendCreated, sendSuccess } from '@/utils/apiResponse';
import { asyncHandler } from '@/utils/asyncHandler';

const addCartItemSchema = z.object({
  productId: z.string().min(1),
  shopId: z.string().optional(),
  quantity: z.number().int().min(1).max(100),
  isGroupDeal: z.boolean().optional(),
  groupCampaignId: z.string().optional(),
});

const updateQuantitySchema = z.object({
  quantity: z.number().int().min(0).max(100),
});

const applyCouponSchema = z.object({
  code: z.string().trim().min(2),
});

export const cartRouter = Router();

cartRouter.use(authenticate, requireRoles('CUSTOMER'));

cartRouter.get(
  '/',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const cart = await cartService.getComputedCart(principal.customerId!);
    sendSuccess(res, cart, 'Cart fetched');
  })
);

cartRouter.post(
  '/items',
  validateBody(addCartItemSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof addCartItemSchema>;
    const cart = await cartService.addItem({
      customerId: principal.customerId!,
      ...body,
    });
    sendCreated(res, cart, 'Item added to cart');
  })
);

cartRouter.patch(
  '/items/:cartItemId',
  validateBody(updateQuantitySchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof updateQuantitySchema>;
    const cart = await cartService.updateItemQuantity({
      customerId: principal.customerId!,
      cartItemId: String(req.params.cartItemId),
      quantity: body.quantity,
    });
    sendSuccess(res, cart, 'Cart item updated');
  })
);

cartRouter.delete(
  '/items/:cartItemId',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const cart = await cartService.removeItem(
      principal.customerId!,
      String(req.params.cartItemId)
    );
    sendSuccess(res, cart, 'Cart item removed');
  })
);

cartRouter.post(
  '/coupon',
  validateBody(applyCouponSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof applyCouponSchema>;
    const cart = await cartService.applyCoupon(principal.customerId!, body.code);
    sendSuccess(res, cart, 'Coupon applied to cart');
  })
);

cartRouter.delete(
  '/',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const cart = await cartService.clearCart(principal.customerId!);
    sendSuccess(res, cart, 'Cart cleared');
  })
);
