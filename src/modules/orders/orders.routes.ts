import { Router, type Response } from 'express';
import { z } from 'zod';
import {
  authenticate,
  getPrincipal,
  requireRoles,
} from '@/middleware/authMiddleware';
import { validateBody } from '@/middleware/validateMiddleware';
import { ordersService } from '@/modules/orders/orders.service';
import type { AuthenticatedRequest } from '@/types/api';
import { sendCreated, sendSuccess } from '@/utils/apiResponse';
import { asyncHandler } from '@/utils/asyncHandler';

const checkoutSchema = z.object({
  buildingName: z.string().trim().min(2),
  flatLabel: z.string().trim().min(1),
  paymentMethod: z.enum(['UPI', 'CARD', 'NET_BANKING', 'COD', 'Card']).transform((val) =>
    val === 'Card' ? 'CARD' : val
  ),
  couponCode: z.string().trim().optional(),
  idempotencyKey: z.string().trim().optional(),
  deliveryInstructions: z.string().trim().optional(),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        shopId: z.string().optional(),
        quantity: z.number().int().min(1),
        isGroupDeal: z.boolean().optional(),
        groupCampaignId: z.string().optional(),
      })
    )
    .optional(),
});

const cancelOrderSchema = z.object({
  reason: z.string().trim().max(240).optional(),
});

export const ordersRouter = Router();

ordersRouter.use(authenticate);

ordersRouter.get(
  '/',
  requireRoles('CUSTOMER'),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const orders = await ordersService.listCustomerOrders(principal.customerId!);
    sendSuccess(res, orders, 'Customer orders fetched');
  })
);

ordersRouter.post(
  '/checkout',
  requireRoles('CUSTOMER'),
  validateBody(checkoutSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof checkoutSchema>;
    const headerIdempotency =
      typeof req.headers['idempotency-key'] === 'string'
        ? req.headers['idempotency-key']
        : undefined;

    const result = await ordersService.createMultiShopCheckout({
      customerId: principal.customerId!,
      actorUserId: principal.userId,
      buildingName: body.buildingName,
      flatLabel: body.flatLabel,
      paymentMethod: body.paymentMethod,
      couponCode: body.couponCode,
      idempotencyKey: body.idempotencyKey || headerIdempotency,
      deliveryInstructions: body.deliveryInstructions,
      items: body.items,
    });

    sendCreated(res, result, 'Order checkout initialized');
  })
);

ordersRouter.get(
  '/:orderId',
  requireRoles('CUSTOMER', 'SUPER_ADMIN'),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const details = await ordersService.getOrderDetails(
      String(req.params.orderId),
      principal.customerId,
      principal.activeRole === 'SUPER_ADMIN'
    );
    sendSuccess(res, details, 'Order details fetched');
  })
);

ordersRouter.get(
  '/:orderId/invoice',
  requireRoles('CUSTOMER'),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const invoice = await ordersService.generateInvoice(
      String(req.params.orderId),
      principal.customerId!
    );
    sendSuccess(res, invoice, 'Order invoice generated');
  })
);

ordersRouter.post(
  '/:orderId/cancel',
  requireRoles('CUSTOMER'),
  validateBody(cancelOrderSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof cancelOrderSchema>;
    const cancelled = await ordersService.cancelCustomerOrder({
      orderId: String(req.params.orderId),
      customerId: principal.customerId!,
      actorUserId: principal.userId,
      reason: body.reason,
    });
    sendSuccess(res, cancelled, 'Order cancelled');
  })
);

ordersRouter.post(
  '/:orderId/reorder',
  requireRoles('CUSTOMER'),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const cart = await ordersService.reorderIntoCart(
      String(req.params.orderId),
      principal.customerId!
    );
    sendSuccess(res, cart, 'Items added to cart from order');
  })
);
