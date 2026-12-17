import { OrderMessageModel, OrderModel, UserProfileModel } from '@/models';
import { emitSocketEvent } from '@/sockets/socketGateway';
import { NotFoundError } from '@/utils/errors';

export const chatService = {
  async getOrderMessages(orderId: string) {
    const order = await OrderModel.findById(orderId).lean();
    if (!order) throw new NotFoundError('Order not found');

    const messages = await OrderMessageModel.find({ orderId: order._id })
      .sort({ createdAt: 1 })
      .lean();

    return messages.map((msg) => ({
      id: String(msg._id),
      orderId: String(msg.orderId),
      senderUserId: String(msg.senderUserId),
      senderRole: msg.senderRole,
      senderName: msg.senderName,
      message: msg.message,
      createdAt: msg.createdAt.toISOString(),
    }));
  },

  async sendOrderMessage(params: {
    orderId: string;
    senderUserId: string;
    senderRole: string;
    message: string;
  }) {
    const order = await OrderModel.findById(params.orderId).lean();
    if (!order) throw new NotFoundError('Order not found');

    const profile = await UserProfileModel.findOne({ userId: params.senderUserId }).lean();
    const senderName = profile?.fullName ?? 'User';

    const created = await OrderMessageModel.create({
      orderId: order._id,
      senderUserId: params.senderUserId,
      senderRole: params.senderRole,
      senderName,
      message: params.message.trim(),
    });

    const payload = {
      id: String(created._id),
      orderId: String(order._id),
      senderUserId: params.senderUserId,
      senderRole: params.senderRole,
      senderName,
      message: created.message,
      createdAt: created.createdAt.toISOString(),
    };

    emitSocketEvent(`order:${String(order._id)}`, 'order:chat_message', payload);

    return payload;
  },
};
