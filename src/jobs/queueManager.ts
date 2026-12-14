import { Queue, Worker, type Job } from 'bullmq';
import IORedis from 'ioredis';
import { env, integrationFlags } from '@/config/env';
import { logger } from '@/config/logger';

export interface NotificationDispatchJob {
  notificationId: string;
}

export interface GroupDeadlineJob {
  campaignId: string;
}

type NotificationJobHandler = (data: NotificationDispatchJob) => Promise<void>;
type GroupDeadlineJobHandler = (data: GroupDeadlineJob) => Promise<void>;

let redisConnection: IORedis | null = null;
let notificationsQueue: Queue<NotificationDispatchJob> | null = null;
let groupDeadlinesQueue: Queue<GroupDeadlineJob> | null = null;
let notificationsWorker: Worker<NotificationDispatchJob> | null = null;
let groupDeadlinesWorker: Worker<GroupDeadlineJob> | null = null;
let fallbackSweeperTimer: ReturnType<typeof setInterval> | null = null;

let registeredNotificationHandler: NotificationJobHandler | null = null;
let registeredDeadlineHandler: GroupDeadlineJobHandler | null = null;

export function getQueueDriverStatus(): 'bullmq-redis' | 'in-process-fallback' {
  return integrationFlags.redisConfigured && env.NODE_ENV !== 'test'
    ? 'bullmq-redis'
    : 'in-process-fallback';
}

export async function initializeQueues(handlers: {
  onDispatchNotification: NotificationJobHandler;
  onProcessGroupDeadline: GroupDeadlineJobHandler;
  onSweepExpiredCampaigns: () => Promise<void>;
}): Promise<void> {
  registeredNotificationHandler = handlers.onDispatchNotification;
  registeredDeadlineHandler = handlers.onProcessGroupDeadline;

  if (integrationFlags.redisConfigured && env.NODE_ENV !== 'test') {
    redisConnection = new IORedis(env.REDIS_URL, { maxRetriesPerRequest: null });
    const connectionOption = { connection: redisConnection as unknown as never };

    notificationsQueue = new Queue<NotificationDispatchJob>(
      'notifications-dispatch',
      connectionOption
    );
    groupDeadlinesQueue = new Queue<GroupDeadlineJob>(
      'group-campaign-deadlines',
      connectionOption
    );

    notificationsWorker = new Worker<NotificationDispatchJob>(
      'notifications-dispatch',
      async (job: Job<NotificationDispatchJob>) => {
        if (registeredNotificationHandler) {
          await registeredNotificationHandler(job.data);
        }
      },
      connectionOption
    );

    groupDeadlinesWorker = new Worker<GroupDeadlineJob>(
      'group-campaign-deadlines',
      async (job: Job<GroupDeadlineJob>) => {
        if (registeredDeadlineHandler) {
          await registeredDeadlineHandler(job.data);
        }
      },
      connectionOption
    );

    logger.info('BullMQ queues initialized with Redis connection');
  } else {
    logger.info('REDIS_URL unset; running notification and deadline queues with in-process fallback');
  }

  if (env.NODE_ENV !== 'test') {
    fallbackSweeperTimer = setInterval(() => {
      handlers.onSweepExpiredCampaigns().catch((error) => {
        logger.error({ err: error }, 'Group campaign sweep failed');
      });
    }, 60_000);
    fallbackSweeperTimer.unref();
  }
}

export async function enqueueNotificationJob(notificationId: string): Promise<void> {
  if (notificationsQueue) {
    await notificationsQueue.add(
      'dispatch-notification',
      { notificationId },
      { attempts: 3, backoff: { type: 'exponential', delay: 2000 } }
    );
    return;
  }

  if (registeredNotificationHandler) {
    setImmediate(() => {
      registeredNotificationHandler?.({ notificationId }).catch((error) => {
        logger.warn({ err: error, notificationId }, 'In-process notification dispatch failed');
      });
    });
  }
}

export async function scheduleGroupDeadlineJob(
  campaignId: string,
  delayMs: number
): Promise<void> {
  if (groupDeadlinesQueue) {
    await groupDeadlinesQueue.add(
      'close-campaign',
      { campaignId },
      { delay: Math.max(0, delayMs), jobId: `deadline-${campaignId}` }
    );
    return;
  }

  if (env.NODE_ENV !== 'test' && registeredDeadlineHandler && delayMs > 0 && delayMs < 2_147_483_647) {
    const timer = setTimeout(() => {
      registeredDeadlineHandler?.({ campaignId }).catch((error) => {
        logger.warn({ err: error, campaignId }, 'Scheduled deadline check failed');
      });
    }, delayMs);
    timer.unref();
  }
}

export async function closeQueues(): Promise<void> {
  if (fallbackSweeperTimer) {
    clearInterval(fallbackSweeperTimer);
    fallbackSweeperTimer = null;
  }
  await Promise.allSettled([
    notificationsWorker?.close(),
    groupDeadlinesWorker?.close(),
    notificationsQueue?.close(),
    groupDeadlinesQueue?.close(),
    redisConnection?.quit(),
  ]);
}
