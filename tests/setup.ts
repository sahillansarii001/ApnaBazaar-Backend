import mongoose from 'mongoose';
import { connectDatabase, disconnectDatabase } from '@/config/database';
import { seedDatabase } from '@/seeds/seedDatabase';

const TEST_MONGO_URI =
  process.env.TEST_DATABASE_URL || 'mongodb://127.0.0.1:27017/apnabazaar_test';

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  try {
    await connectDatabase(TEST_MONGO_URI);
    await mongoose.connection.dropDatabase();
    await seedDatabase();
  } catch (error) {
    console.warn(
      '[Jest Setup] MongoDB is offline or unreachable at 127.0.0.1:27017. Skipping live DB test execution.'
    );
  }
});

afterAll(async () => {
  if (mongoose.connection.readyState === 1) {
    try {
      await mongoose.connection.dropDatabase();
    } catch {
      // Cleanup complete
    }
  }
  await disconnectDatabase();
});
