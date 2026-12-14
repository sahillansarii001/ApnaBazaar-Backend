import http from 'node:http';
import os from 'node:os';
import { createApp } from '@/app';
import { connectDatabase, disconnectDatabase } from '@/config/database';
import { env } from '@/config/env';
import { logger } from '@/config/logger';
import { closeQueues, initializeQueues } from '@/jobs/queueManager';
import { groupsService } from '@/modules/groups/groups.service';
import { notificationsService } from '@/modules/notifications/notifications.service';
import { seedDatabase } from '@/seeds/seedDatabase';
import {
  closeSocketGateway,
  initializeSocketGateway,
} from '@/sockets/socketGateway';

async function startServer(): Promise<void> {
  await connectDatabase();

  if (env.NODE_ENV === 'development') {
    await seedDatabase();
  }

  const app = createApp();
  const httpServer = http.createServer(app);
  initializeSocketGateway(httpServer);

  await initializeQueues({
    onDispatchNotification: async ({ notificationId }) => {
      await notificationsService.processQueuedDispatch(notificationId);
    },
    onProcessGroupDeadline: async ({ campaignId }) => {
      await groupsService.processCampaignDeadline(campaignId);
    },
    onSweepExpiredCampaigns: async () => {
      await groupsService.sweepExpiredCampaigns();
    },
  });

  httpServer.listen(env.PORT, () => {
    const lanUrls = Object.values(os.networkInterfaces())
      .flat()
      .filter(
        (iface): iface is os.NetworkInterfaceInfo =>
          Boolean(iface && iface.family === 'IPv4' && !iface.internal)
      )
      .map((iface) => `http://${iface.address}:${env.PORT}`);

    logger.info(
      { port: env.PORT, env: env.NODE_ENV, lanUrls },
      `Apna Bazaar API listening on http://localhost:${env.PORT}`
    );
  });

  const gracefulShutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down server cleanly');
    closeSocketGateway();
    await closeQueues();
    await disconnectDatabase();
    httpServer.close(() => {
      process.exit(0);
    });
  };

  process.on('SIGINT', () => {
    void gracefulShutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void gracefulShutdown('SIGTERM');
  });
}

startServer().catch((error) => {
  logger.error(
    { reason: error instanceof Error ? error.message : String(error) },
    'Failed to start Apna Bazaar backend server'
  );
  process.exit(1);
});
