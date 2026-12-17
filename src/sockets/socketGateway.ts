import type { Server as HttpServer } from 'node:http';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import { env } from '@/config/env';
import { logger } from '@/config/logger';
import { resolveSocketPrincipal } from '@/middleware/authMiddleware';
import {
  DeliveryAssignmentModel,
  OrderModel,
  ShopModel,
  ShopOrderModel,
} from '@/models';
import type { AuthenticatedPrincipal } from '@/types/api';

let ioInstance: SocketIOServer | null = null;

interface AuthenticatedSocket extends Socket {
  data: {
    principal?: AuthenticatedPrincipal;
  };
}

export function initializeSocketGateway(httpServer: HttpServer): SocketIOServer {
  ioInstance = new SocketIOServer(httpServer, {
    cors: {
      origin: env.allowedOriginsList,
      methods: ['GET', 'POST'],
      credentials: true,
    },
  });

  ioInstance.use(async (socket: AuthenticatedSocket, next) => {
    try {
      const handshakeToken =
        (typeof socket.handshake.auth?.token === 'string' && socket.handshake.auth.token) ||
        (typeof socket.handshake.headers.authorization === 'string' &&
          socket.handshake.headers.authorization.replace(/^Bearer\s+/i, '')) ||
        '';

      if (!handshakeToken) {
        next(new Error('Unauthorized socket connection'));
        return;
      }

      const principal = await resolveSocketPrincipal(handshakeToken);
      socket.data.principal = principal;
      next();
    } catch {
      next(new Error('Invalid socket authentication token'));
    }
  });

  ioInstance.on('connection', async (socket: AuthenticatedSocket) => {
    const principal = socket.data.principal;
    if (!principal) {
      socket.disconnect(true);
      return;
    }

    await socket.join(`user:${principal.userId}`);

    if (
      principal.activeRole === 'VENDOR' &&
      principal.vendorId &&
      principal.approvalStatus === 'APPROVED'
    ) {
      const vendorShops = await ShopModel.find({
        vendorId: principal.vendorId,
        deletedAt: { $exists: false },
      })
        .select('_id')
        .lean();

      for (const shop of vendorShops) {
        await socket.join(`shop:${String(shop._id)}`);
      }
    }

    if (
      principal.activeRole === 'DELIVERY_PARTNER' &&
      principal.deliveryPartnerId &&
      principal.approvalStatus === 'APPROVED'
    ) {
      await socket.join(`delivery:${principal.deliveryPartnerId}`);
      await socket.join('delivery:pool');
    }

    if (principal.activeRole === 'BUILDING_ADMIN' && principal.buildingId) {
      await socket.join(`building:${principal.buildingId}`);
    }

    if (principal.activeRole === 'SUPER_ADMIN') {
      await socket.join('admin:operations');
    }

    socket.on('subscribe:group', async (campaignId: string) => {
      if (typeof campaignId !== 'string' || !campaignId) return;
      await socket.join(`group:${campaignId}`);
    });

    socket.on('subscribe:order', async (orderId: string) => {
      if (typeof orderId !== 'string' || !orderId) return;
      const order = await OrderModel.findById(orderId).lean();
      if (!order) return;

      const isOwningCustomer =
        Boolean(principal.customerId) &&
        String(order.customerId) === principal.customerId;
      const isSuperAdmin = principal.activeRole === 'SUPER_ADMIN';

      let isAssignedPartner = false;
      if (principal.deliveryPartnerId) {
        const assignmentExists = await DeliveryAssignmentModel.exists({
          orderId: order._id,
          partnerId: principal.deliveryPartnerId,
        });
        isAssignedPartner = Boolean(assignmentExists);
      }

      let isShopVendor = false;
      if (principal.vendorId) {
        const vendorShops = await ShopModel.find({ vendorId: principal.vendorId })
          .select('_id')
          .lean();
        const vendorShopIds = vendorShops.map((shop) => shop._id);
        const shopOrderExists = await ShopOrderModel.exists({
          orderId: order._id,
          shopId: { $in: vendorShopIds },
        });
        isShopVendor = Boolean(shopOrderExists);
      }

      if (isOwningCustomer || isSuperAdmin || isAssignedPartner || isShopVendor) {
        await socket.join(`order:${orderId}`);
      }
    });

    socket.on('disconnect', () => {
      logger.debug('Socket Client Disconnected');
    });
  });

  return ioInstance;
}

export function emitSocketEvent(
  roomName: string,
  eventName: string,
  payload: Record<string, unknown>
): void {
  if (!ioInstance) return;
  ioInstance.to(roomName).emit(eventName, payload);
}

export function closeSocketGateway(): void {
  if (ioInstance) {
    ioInstance.close();
    ioInstance = null;
  }
}
