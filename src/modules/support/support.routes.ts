import { Router, type Response } from 'express';
import { z } from 'zod';
import {
  authenticate,
  getPrincipal,
  requireRoles,
} from '@/middleware/authMiddleware';
import { validateBody } from '@/middleware/validateMiddleware';
import {
  CustomerModel,
  OrderModel,
  SupportTicketModel,
  SupportTicketReplyModel,
  UserModel,
  UserProfileModel,
} from '@/models';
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
    const filter: Record<string, unknown> =
      principal.activeRole === 'SUPER_ADMIN'
        ? {}
        : { customerId: principal.customerId };

    if (typeof req.query.status === 'string' && req.query.status !== 'ALL') {
      filter.status = req.query.status.toUpperCase();
    }

    const tickets = await SupportTicketModel.find(filter)
      .sort({ createdAt: -1 })
      .lean();

    if (tickets.length === 0) {
      sendSuccess(res, [], 'Support tickets fetched');
      return;
    }

    const ticketIds = tickets.map((ticket) => ticket._id);
    const customerIds = Array.from(
      new Set(tickets.map((ticket) => String(ticket.customerId)).filter(Boolean))
    );
    const orderIds = Array.from(
      new Set(tickets.map((ticket) => String(ticket.orderId ?? '')).filter(Boolean))
    );

    const [customers, orders, replies] = await Promise.all([
      CustomerModel.find({ _id: { $in: customerIds } }).lean(),
      orderIds.length > 0
        ? OrderModel.find({ _id: { $in: orderIds } }).select('orderNumber').lean()
        : Promise.resolve([]),
      SupportTicketReplyModel.find({ ticketId: { $in: ticketIds } })
        .sort({ createdAt: 1 })
        .lean(),
    ]);

    const userIds = Array.from(
      new Set([
        ...customers.map((customer) => String(customer.userId)),
        ...replies.map((reply) => String(reply.authorUserId)),
      ])
    );

    const [users, profiles] = await Promise.all([
      userIds.length > 0
        ? UserModel.find({ _id: { $in: userIds } })
            .select('phone email primaryRole')
            .lean()
        : Promise.resolve([]),
      userIds.length > 0
        ? UserProfileModel.find({ userId: { $in: userIds } })
            .select('userId fullName')
            .lean()
        : Promise.resolve([]),
    ]);

    const customerById = new Map(customers.map((c) => [String(c._id), c]));
    const orderById = new Map(orders.map((o) => [String(o._id), o]));
    const userById = new Map(users.map((u) => [String(u._id), u]));
    const profileByUserId = new Map(profiles.map((p) => [String(p.userId), p]));

    const repliesByTicketId = new Map<
      string,
      Array<{
        _id: string;
        message: string;
        authorName: string;
        authorRole: string;
        createdAt: Date;
      }>
    >();

    for (const reply of replies) {
      const uid = String(reply.authorUserId);
      const authorUser = userById.get(uid);
      const authorProfile = profileByUserId.get(uid);
      const bucket = repliesByTicketId.get(String(reply.ticketId)) ?? [];
      bucket.push({
        _id: String(reply._id),
        message: reply.message,
        authorName:
          authorProfile?.fullName ??
          (authorUser?.primaryRole === 'SUPER_ADMIN' ? 'Support Team' : 'Customer'),
        authorRole: authorUser?.primaryRole ?? 'CUSTOMER',
        createdAt: reply.createdAt,
      });
      repliesByTicketId.set(String(reply.ticketId), bucket);
    }

    const hydrated = tickets.map((ticket) => {
      const customer = customerById.get(String(ticket.customerId));
      const uid = customer ? String(customer.userId) : '';
      const customerUser = uid ? userById.get(uid) : undefined;
      const customerProfile = uid ? profileByUserId.get(uid) : undefined;
      const order = ticket.orderId ? orderById.get(String(ticket.orderId)) : undefined;

      return {
        ...ticket,
        _id: String(ticket._id),
        customerName: customerProfile?.fullName ?? 'Customer',
        customerPhone: customerUser?.phone ?? '',
        ...(order?.orderNumber ? { orderNumber: order.orderNumber } : {}),
        replies: repliesByTicketId.get(String(ticket._id)) ?? [],
      };
    });

    sendSuccess(res, hydrated, 'Support tickets fetched');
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
    const ticket = await SupportTicketModel.findById(req.params.ticketId);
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

    if (principal.activeRole === 'SUPER_ADMIN' && ticket.status === 'OPEN') {
      ticket.status = 'IN_PROGRESS';
      ticket.assignedAdminId = principal.userId as unknown as typeof ticket.assignedAdminId;
      await ticket.save();
    }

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
