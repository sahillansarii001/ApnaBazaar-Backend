import mongoose from 'mongoose';
import { connectDatabase, disconnectDatabase } from '@/config/database';
import { seedDatabase } from '@/seeds/seedDatabase';

const TEST_MONGO_URI =
  process.env.TEST_DATABASE_URL || 'mongodb://localhost:27017/apnabazaar_test';

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  await connectDatabase(TEST_MONGO_URI);
  await mongoose.connection.dropDatabase();
  await seedDatabase();
});

afterAll(async () => {
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase();
  }
  await disconnectDatabase();
});
