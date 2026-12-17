import mongoose from 'mongoose';
import { connectDatabase, disconnectDatabase } from '@/config/database';
import { logger } from '@/config/logger';
import { CustomerModel, DeliveryPartnerModel, VendorModel } from '@/models';

const PRESERVED_COLLECTIONS = new Set([
  'users',
  'userprofiles',
  'userroleassignments',
  'customers',
  'vendors',
  'deliverypartners',
  'buildingadmins',
  'admins',
  'buildings',
  'buildingfloors',
  'flats',
  'residentmemberships',
  'categories',
  'customeraddresses',
  'addresses',
]);

export async function purgeOperationalDataKeepAccounts(): Promise<void> {
  logger.info('Purging operational data (orders, revenue, products, shops, payouts) while keeping user accounts...');

  const db = mongoose.connection.db;
  if (!db) {
    throw new Error('Database connection is not active.');
  }

  const collections = await db.listCollections().toArray();

  for (const collectionInfo of collections) {
    const name = collectionInfo.name;
    if (!PRESERVED_COLLECTIONS.has(name)) {
      await db.collection(name).deleteMany({});
      logger.info(`Cleared collection: ${name}`);
    }
  }

  // Reset ledgers to zero on user account profiles without deleting any user accounts
  await Promise.all([
    VendorModel.updateMany(
      {},
      { $set: { availableBalance: 0, pendingSettlement: 0, totalRevenue: 0 } }
    ),
    CustomerModel.updateMany({}, { $set: { ordersCount: 0, totalSpent: 0 } }),
    DeliveryPartnerModel.updateMany(
      {},
      {
        $set: {
          todayDeliveries: 0,
          todayEarnings: 0,
          completedTrips: 0,
          availableBalance: 0,
        },
      }
    ),
  ]);

  logger.info('Operational data purged successfully. All user accounts preserved with 0 ledger balances.');
}

if (require.main === module) {
  connectDatabase()
    .then(() => purgeOperationalDataKeepAccounts())
    .then(() => disconnectDatabase())
    .catch((err) => {
      logger.error({ err }, 'Failed to purge operational data');
      process.exit(1);
    });
}
