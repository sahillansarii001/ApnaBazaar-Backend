import http from 'node:http';
import os from 'node:os';
import { createApp } from '@/app';
import { connectDatabase, disconnectDatabase } from '@/config/database';
import { env } from '@/config/env';
import { logger } from '@/config/logger';
import { closeQueues, initializeQueues } from '@/jobs/queueManager';
import { groupsService } from '@/modules/groups/groups.service';
import { notificationsService } from '@/modules/notifications/notifications.service';
import {
  closeSocketGateway,
  initializeSocketGateway,
} from '@/sockets/socketGateway';

function collectLanUrls(port: number): string[] {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter(
      (iface): iface is os.NetworkInterfaceInfo =>
        Boolean(iface && iface.family === 'IPv4' && !iface.internal)
    )
    .map((iface) => `http://${iface.address}:${port}`);
}

type ListenError = Error & { code?: string };

function formatListenError(error: ListenError, port: number): Error {
  if (error.code === 'EADDRINUSE') {
    return new Error(
      `Port ${port} is already in use by another process. Stop the existing server on port ${port} or configure another PORT in Server/.env.`
    );
  }
  if (error.code === 'EACCES') {
    return new Error(`Permission denied while binding port ${port}.`);
  }
  return error;
}

function bindHttpServer(httpServer: http.Server, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const onError = (error: ListenError) => {
      httpServer.off('listening', onListening);
      reject(formatListenError(error, port));
    };
    const onListening = () => {
      httpServer.off('error', onError);
      resolve();
    };

    httpServer.once('error', onError);
    httpServer.once('listening', onListening);
    httpServer.listen(port);
  });
}

async function startServer(): Promise<void> {
  await connectDatabase();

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

  let shuttingDown = false;
  const gracefulShutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;

    logger.info(`Shutting Down Server Cleanly (${signal})`);
    closeSocketGateway();
    await closeQueues();
    await disconnectDatabase();

    if (typeof httpServer.closeAllConnections === 'function') {
      httpServer.closeAllConnections();
    }

    await new Promise<void>((resolve) => {
      const timeout = setTimeout(resolve, 1500);
      timeout.unref();
      httpServer.close(() => {
        clearTimeout(timeout);
        resolve();
      });
    });

    process.exit(0);
  };

  process.once('SIGINT', () => {
    void gracefulShutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void gracefulShutdown('SIGTERM');
  });

  try {
    await bindHttpServer(httpServer, env.PORT);
  } catch (error) {
    closeSocketGateway();
    await closeQueues();
    await disconnectDatabase();
    throw error;
  }

  httpServer.on('error', (error) => {
    logger.error({ reason: error.message }, 'HTTP Server Runtime Error');
  });

  const lanUrls = collectLanUrls(env.PORT);
  const lanInfo = lanUrls.length > 0 ? ` | LAN: ${lanUrls.join(', ')}` : '';
  logger.info(
    `Apna Bazaar Server Started Successfully on http://localhost:${env.PORT}${lanInfo}`
  );
}

startServer().catch((error) => {
  logger.error(
    { reason: error instanceof Error ? error.message : String(error) },
    'Failed to Start Apna Bazaar Server'
  );
  process.exit(1);
});
