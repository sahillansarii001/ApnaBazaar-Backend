import compression from 'compression';
import cors from 'cors';
import express, { Router, type Request } from 'express';
import helmet from 'helmet';
import mongoose from 'mongoose';
import pinoHttp from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { env, integrationFlags } from '@/config/env';
import { getDatabaseConnectionMode } from '@/config/database';
import { logger } from '@/config/logger';
import { openApiSpec } from '@/config/swagger';
import { getQueueDriverStatus } from '@/jobs/queueManager';
import {
  errorMiddleware,
  notFoundMiddleware,
} from '@/middleware/errorMiddleware';
import { apiRateLimiter } from '@/middleware/rateLimitMiddleware';
import { adminRouter } from '@/modules/admin/admin.routes';
import { analyticsRouter } from '@/modules/analytics/analytics.routes';
import { announcementsRouter } from '@/modules/announcements/announcements.routes';
import { authRouter } from '@/modules/auth/auth.routes';
import { buildingsRouter } from '@/modules/buildings/buildings.routes';
import { bulkOrdersRouter } from '@/modules/bulkOrders/bulkOrders.routes';
import { cartRouter } from '@/modules/cart/cart.routes';
import { categoriesRouter } from '@/modules/categories/categories.routes';
import { couponsRouter } from '@/modules/coupons/coupons.routes';
import { customersRouter } from '@/modules/customers/customers.routes';
import { deliveryRouter } from '@/modules/delivery/delivery.routes';
import { groupsRouter } from '@/modules/groups/groups.routes';
import { inventoryRouter } from '@/modules/inventory/inventory.routes';
import { notificationsRouter } from '@/modules/notifications/notifications.routes';
import { ordersRouter } from '@/modules/orders/orders.routes';
import { packagesRouter } from '@/modules/packages/packages.routes';
import { paymentsRouter } from '@/modules/payments/payments.routes';
import { productsRouter } from '@/modules/products/products.routes';
import { qrRouter } from '@/modules/qr/qr.routes';
import { refundsRouter } from '@/modules/refunds/refunds.routes';
import { residentsRouter } from '@/modules/residents/residents.routes';
import { reviewsRouter } from '@/modules/reviews/reviews.routes';
import { shopsRouter } from '@/modules/shops/shops.routes';
import { supportRouter } from '@/modules/support/support.routes';
import { chatRouter } from '@/modules/chat/chat.routes';
import { uploadsRouter } from '@/modules/uploads/uploads.routes';
import { usersRouter } from '@/modules/users/users.routes';
import { vendorsRouter } from '@/modules/vendors/vendors.routes';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        if (
          !origin ||
          env.allowedOriginsList.includes(origin) ||
          env.NODE_ENV !== 'production'
        ) {
          callback(null, true);
          return;
        }
        callback(new Error('Origin not allowed by CORS'));
      },
      credentials: true,
    })
  );

  app.use(compression());
  app.use(
    express.json({
      limit: '6mb',
      verify: (req, _res, buffer) => {
        (req as Request & { rawBody?: string }).rawBody = buffer.toString('utf8');
      },
    })
  );
  app.use(express.urlencoded({ extended: true, limit: '6mb' }));

  if (env.NODE_ENV !== 'test') {
    app.use(
      pinoHttp({
        logger,
        serializers: {
          req: (req: Request) => ({
            method: req.method,
            url: req.originalUrl || req.url,
          }),
          res: (res) => ({
            statusCode: res.statusCode,
          }),
        },
      })
    );
  }

  app.use('/api', apiRateLimiter);

  app.get('/health', (_req, res) => {
    const databaseConnected = mongoose.connection.readyState === 1;
    res.status(databaseConnected ? 200 : 503).json({
      success: databaseConnected,
      service: 'apnabazaar-backend',
      environment: env.NODE_ENV,
      database: databaseConnected ? 'connected' : 'disconnected',
      databaseMode: getDatabaseConnectionMode(),
      queueDriver: getQueueDriverStatus(),
      integrations: integrationFlags,
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));
  app.get('/api/v1/docs.json', (_req, res) => {
    res.json(openApiSpec);
  });

  const v1Router = Router();
  v1Router.get('/health', (_req, res) => {
    const databaseConnected = mongoose.connection.readyState === 1;
    res.status(databaseConnected ? 200 : 503).json({
      success: databaseConnected,
      service: 'apnabazaar-backend',
      environment: env.NODE_ENV,
      database: databaseConnected ? 'connected' : 'disconnected',
      databaseMode: getDatabaseConnectionMode(),
      queueDriver: getQueueDriverStatus(),
      integrations: integrationFlags,
      timestamp: new Date().toISOString(),
    });
  });
  v1Router.use('/auth', authRouter);
  v1Router.use('/users', usersRouter);
  v1Router.use('/customers', customersRouter);
  v1Router.use('/vendors', vendorsRouter);
  v1Router.use('/shops', shopsRouter);
  v1Router.use('/categories', categoriesRouter);
  v1Router.use('/products', productsRouter);
  v1Router.use('/inventory', inventoryRouter);
  v1Router.use('/cart', cartRouter);
  v1Router.use('/groups', groupsRouter);
  v1Router.use('/bulk-orders', bulkOrdersRouter);
  v1Router.use('/orders', ordersRouter);
  v1Router.use('/payments', paymentsRouter);
  v1Router.use('/refunds', refundsRouter);
  v1Router.use('/delivery', deliveryRouter);
  v1Router.use('/packages', packagesRouter);
  v1Router.use('/qr', qrRouter);
  v1Router.use('/buildings', buildingsRouter);
  v1Router.use('/building-admin', buildingsRouter);
  v1Router.use('/residents', residentsRouter);
  v1Router.use('/announcements', announcementsRouter);
  v1Router.use('/coupons', couponsRouter);
  v1Router.use('/notifications', notificationsRouter);
  v1Router.use('/reviews', reviewsRouter);
  v1Router.use('/support', supportRouter);
  v1Router.use('/chat', chatRouter);
  v1Router.use('/admin', adminRouter);
  v1Router.use('/analytics', analyticsRouter);
  v1Router.use('/uploads', uploadsRouter);

  app.use('/api/v1', v1Router);

  app.use(notFoundMiddleware);
  app.use(errorMiddleware);

  return app;
}
