import { Router, type Response } from 'express';
import { z } from 'zod';
import {
  authenticate,
  getPrincipal,
  requireRoles,
} from '@/middleware/authMiddleware';
import { validateBody } from '@/middleware/validateMiddleware';
import { SupportTicketModel, SupportTicketReplyModel } from '@/models';
import { recordAuditEvent } from '@/services/auditService';
import type { AuthenticatedRequest } from '@/types/api';
import { sendCreated, sendSuccess } from '@/utils/apiResponse';
import { asyncHandler } from '@/utils/asyncHandler';
import { ForbiddenError, NotFoundError } from '@/utils/errors';

const createTicketSchema = z.object({
  orderId: z.string().optional(),
  subject: z.string().trim().min(4),
  description: z.string().trim().min(10),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).default('MEDIUM'),
});

const replySchema = z.object({
  message: z.string().trim().min(2),
});

const statusSchema = z.object({
  status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'ESCALATED', 'CLOSED']),
  resolutionNote: z.string().optional(),
});

export const supportRouter = Router();

supportRouter.use(authenticate);

supportRouter.get(
  '/tickets',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const filter =
      principal.activeRole === 'SUPER_ADMIN'
        ? {}
        : { customerId: principal.customerId };
    const tickets = await SupportTicketModel.find(filter)
      .sort({ createdAt: -1 })
      .lean();
    sendSuccess(res, tickets, 'Support tickets fetched');
  })
);

supportRouter.post(
  '/tickets',
  requireRoles('CUSTOMER'),
  validateBody(createTicketSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof createTicketSchema>;
    const ticket = await SupportTicketModel.create({
      ticketCode: `#TKT-${Math.floor(205 + Math.random() * 790)}`,
      customerId: principal.customerId,
      orderId: body.orderId,
      subject: body.subject,
      description: body.description,
      priority: body.priority,
      status: 'OPEN',
    });
    sendCreated(res, ticket, 'Support ticket created');
  })
);

supportRouter.post(
  '/tickets/:ticketId/replies',
  validateBody(replySchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const ticket = await SupportTicketModel.findById(req.params.ticketId).lean();
    if (!ticket) throw new NotFoundError('Support ticket not found');

    if (
      principal.activeRole !== 'SUPER_ADMIN' &&
      String(ticket.customerId) !== principal.customerId
    ) {
      throw new ForbiddenError('Cannot reply to another customer ticket');
    }

    const body = req.body as z.infer<typeof replySchema>;
    const reply = await SupportTicketReplyModel.create({
      ticketId: ticket._id,
      authorUserId: principal.userId,
      message: body.message,
    });
    sendCreated(res, reply, 'Reply added to support ticket');
  })
);

supportRouter.patch(
  '/tickets/:ticketId/status',
  requireRoles('SUPER_ADMIN'),
  validateBody(statusSchema),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const body = req.body as z.infer<typeof statusSchema>;
    const updated = await SupportTicketModel.findByIdAndUpdate(
      req.params.ticketId,
      {
        $set: {
          status: body.status,
          resolutionNote: body.resolutionNote,
          assignedAdminId: principal.userId,
        },
      },
      { new: true }
    ).lean();
    if (!updated) throw new NotFoundError('Ticket not found');

    await recordAuditEvent({
      actorUserId: principal.userId,
      actorRole: 'SUPER_ADMIN',
      action: 'TICKET_STATUS_UPDATED',
      resourceType: 'SupportTicket',
      resourceId: String(updated._id),
      details: { status: body.status },
    });

    sendSuccess(res, updated, 'Ticket status updated');
  })
);
