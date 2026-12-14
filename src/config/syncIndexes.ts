import mongoose from 'mongoose';
import { connectDatabase, disconnectDatabase } from '@/config/database';
import '@/models';

async function syncAllModelIndexes(): Promise<void> {
  await connectDatabase();
  const modelNames = mongoose.modelNames();
  for (const modelName of modelNames) {
    await mongoose.model(modelName).syncIndexes();
  }
  await disconnectDatabase();
  process.stdout.write(`Synchronized indexes for ${modelNames.length} MongoDB collections.\n`);
}

if (require.main === module) {
  syncAllModelIndexes().catch((error) => {
    console.error('Failed to sync MongoDB indexes:', error);
    process.exit(1);
  });
}
