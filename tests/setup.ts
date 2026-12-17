import mongoose from 'mongoose';
import { connectDatabase, disconnectDatabase } from '@/config/database';
import { seedTestDatabase, setFixtures } from './helpers/fixtures';

beforeAll(async () => {
  await connectDatabase(process.env.TEST_DATABASE_URL as string);
  await mongoose.connection.dropDatabase();
  const fixtures = await seedTestDatabase();
  setFixtures(fixtures);
}, 180000);

afterAll(async () => {
  if (mongoose.connection.readyState === 1) {
    try {
      await mongoose.connection.dropDatabase();
    } catch {
      // Cleanup is best effort
    }
  }
  await disconnectDatabase();
}, 120000);
