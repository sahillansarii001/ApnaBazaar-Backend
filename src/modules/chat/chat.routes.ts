import { Router, type Response } from 'express';
import { z } from 'zod';
import { authenticate, getPrincipal } from '@/middleware/authMiddleware';
import { validateBody } from '@/middleware/validateMiddleware';
import { chatService } from '@/modules/chat/chat.service';
import type { AuthenticatedRequest } from '@/types/api';
import { sendCreated, sendSuccess } from '@/utils/apiResponse';
import { asyncHandler } from '@/utils/asyncHandler';

const sendMessageSchema = z.object({
  message: z.string().trim().min(1).max(500),
});

export const chatRouter = Router();

chatRouter.use(authenticate);

chatRouter.get(
  '/orders/:orderId/messages',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const messages = await chatService.getOrderMessages(String(req.params.orderId));
    sendSuccess(res, messages, 'Order messages fetched');
  })
);

chatRouter.post(
  '/orders/:orderId/messages',
  validateBody(sendMessageSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof sendMessageSchema>;
    const created = await chatService.sendOrderMessage({
      orderId: String(req.params.orderId),
      senderUserId: principal.userId,
      senderRole: principal.activeRole,
      message: body.message,
    });
    sendCreated(res, created, 'Order message sent');
  })
);
