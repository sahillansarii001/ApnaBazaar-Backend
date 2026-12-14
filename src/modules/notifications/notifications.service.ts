import type { NotificationChannel } from '@/constants/domainRules';
import {
  dispatchEmailNotification,
  dispatchPushNotification,
  dispatchWhatsAppMessage,
} from '@/integrations/messaging/notificationChannelsAdapter';
import { enqueueNotificationJob } from '@/jobs/queueManager';
import {
  NotificationDeviceModel,
  NotificationModel,
  UserModel,
  UserProfileModel,
} from '@/models';
import { emitSocketEvent } from '@/sockets/socketGateway';
import { NotFoundError } from '@/utils/errors';

export const notificationsService = {
  async createAndQueue(params: {
    userId: string;
    title: string;
    body: string;
    category: string;
    channel?: NotificationChannel;
    data?: Record<string, unknown>;
  }) {
    const channel = params.channel ?? 'IN_APP';
    const isInApp = channel === 'IN_APP';

    const notification = await NotificationModel.create({
      userId: params.userId,
      title: params.title,
      body: params.body,
      category: params.category,
      channel,
      deliveryStatus: isInApp ? 'DELIVERED' : 'QUEUED',
      sentAt: isInApp ? new Date() : undefined,
      data: params.data,
    });

    emitSocketEvent(`user:${params.userId}`, 'notification:new', {
      notificationId: String(notification._id),
      title: notification.title,
      body: notification.body,
      category: notification.category,
      createdAt: notification.createdAt.toISOString(),
    });

    if (!isInApp) {
      await enqueueNotificationJob(String(notification._id));
    }

    return notification;
  },

  async processQueuedDispatch(notificationId: string): Promise<void> {
    const notification = await NotificationModel.findById(notificationId);
    if (!notification || notification.deliveryStatus !== 'QUEUED') {
      return;
    }

    const [user, profile, devices] = await Promise.all([
      UserModel.findById(notification.userId).lean(),
      UserProfileModel.findOne({ userId: notification.userId }).lean(),
      NotificationDeviceModel.find({
        userId: notification.userId,
        isActive: true,
      }).lean(),
    ]);

    if (!user) {
      await NotificationModel.findByIdAndUpdate(notification._id, {
        deliveryStatus: 'FAILED',
        failureReason: 'USER_NOT_FOUND',
      });
      return;
    }

    let outcome = { delivered: false, failureReason: 'UNSUPPORTED_CHANNEL' } as {
      delivered: boolean;
      failureReason?: string;
    };

    if (notification.channel === 'PUSH' && (profile?.pushEnabled ?? true)) {
      outcome = await dispatchPushNotification({
        deviceTokens: devices.map((device) => device.deviceToken),
        title: notification.title,
        body: notification.body,
      });
    } else if (notification.channel === 'EMAIL' && (profile?.emailEnabled ?? true)) {
      outcome = await dispatchEmailNotification({
        toEmail: user.email,
        subject: notification.title,
        textBody: notification.body,
      });
    } else if (notification.channel === 'WHATSAPP') {
      outcome = await dispatchWhatsAppMessage({
        toPhone: user.phone,
        textBody: `${notification.title}\n${notification.body}`,
      });
    } else if (notification.channel === 'SMS') {
      outcome = {
        delivered: false,
        failureReason: 'SMS_CHANNEL_DISABLED',
      };
    }

    await NotificationModel.findByIdAndUpdate(notification._id, {
      deliveryStatus: outcome.delivered ? 'SENT' : 'FAILED',
      failureReason: outcome.delivered ? undefined : outcome.failureReason,
      sentAt: outcome.delivered ? new Date() : undefined,
    });
  },

  async listForUser(userId: string) {
    return NotificationModel.find({ userId })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
  },

  async markAsRead(userId: string, notificationId: string) {
    const updated = await NotificationModel.findOneAndUpdate(
      { _id: notificationId, userId },
      { $set: { readAt: new Date(), deliveryStatus: 'DELIVERED' } },
      { new: true }
    ).lean();

    if (!updated) {
      throw new NotFoundError('Notification not found');
    }
    return updated;
  },

  async registerDevice(userId: string, deviceToken: string, platform: string) {
    return NotificationDeviceModel.findOneAndUpdate(
      { userId, deviceToken },
      { $set: { platform, isActive: true } },
      { upsert: true, new: true }
    ).lean();
  },
};
