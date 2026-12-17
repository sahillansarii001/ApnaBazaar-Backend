import path from 'node:path';
import dotenv from 'dotenv';

// Load Server/.env, then force a safe test environment BEFORE any app module loads.
dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

const baseUri =
  process.env.TEST_DATABASE_URL ||
  process.env.DATABASE_URL ||
  'mongodb://127.0.0.1:27017/apnabazaar';

let testUri = baseUri;
if (!process.env.TEST_DATABASE_URL) {
  const parsed = new URL(baseUri);
  parsed.pathname = '/apnabazaar_test';
  testUri = parsed.toString();
}

const parsedTestUri = new URL(testUri);
if (parsedTestUri.pathname !== '/apnabazaar_test') {
  throw new Error(
    `Refusing to run tests against non-test database: ${parsedTestUri.pathname}`
  );
}

process.env.NODE_ENV = 'test';
process.env.PORT = '4000';
process.env.DATABASE_URL = testUri;
process.env.TEST_DATABASE_URL = testUri;
process.env.DATABASE_FALLBACK_URL = '';
// Keep tests deterministic and offline: no Redis BullMQ workers, no external email.
process.env.REDIS_URL = '';
process.env.RESEND_API_KEY = '';
process.env.RAZORPAY_WEBHOOK_SECRET = '';
process.env.GOOGLE_MAPS_API_KEY = '';
process.env.WHATSAPP_ACCESS_TOKEN = '';
process.env.WHATSAPP_PHONE_NUMBER_ID = '';
process.env.DIGILOCKER_CLIENT_ID = '';
process.env.DIGILOCKER_CLIENT_SECRET = '';
