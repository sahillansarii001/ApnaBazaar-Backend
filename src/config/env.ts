import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const environmentSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  API_BASE_URL: z.string().url().default('http://localhost:4000'),
  FRONTEND_URL: z.string().default('http://localhost:8081'),
  ALLOWED_ORIGINS: z
    .string()
    .default('http://localhost:8081,http://localhost:19006,http://localhost:3000'),
  DATABASE_URL: z
    .string()
    .min(1)
    .default('mongodb://localhost:27017/apnabazaar'),
  JWT_SECRET: z
    .string()
    .min(16)
    .default('apnabazaar-local-dev-jwt-secret-key-2026'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  QR_SIGNING_SECRET: z
    .string()
    .min(16)
    .default('apnabazaar-local-qr-signing-secret-2026'),
  SUPABASE_URL: z.string().optional().default(''),
  SUPABASE_ANON_KEY: z.string().optional().default(''),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional().default(''),
  SUPABASE_JWT_SECRET: z.string().optional().default(''),
  REDIS_URL: z.string().optional().default(''),
  RAZORPAY_KEY_ID: z.string().optional().default(''),
  RAZORPAY_KEY_SECRET: z.string().optional().default(''),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional().default(''),
  CLOUDINARY_CLOUD_NAME: z.string().optional().default(''),
  CLOUDINARY_API_KEY: z.string().optional().default(''),
  CLOUDINARY_API_SECRET: z.string().optional().default(''),
  FIREBASE_PROJECT_ID: z.string().optional().default(''),
  FIREBASE_CLIENT_EMAIL: z.string().optional().default(''),
  FIREBASE_PRIVATE_KEY: z.string().optional().default(''),
  GOOGLE_MAPS_API_KEY: z.string().optional().default(''),
  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.coerce.number().int().optional().default(587),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  SMTP_FROM: z.string().optional().default('noreply@apnabazaar.local'),
  TWILIO_ACCOUNT_SID: z.string().optional().default(''),
  TWILIO_AUTH_TOKEN: z.string().optional().default(''),
  TWILIO_PHONE_NUMBER: z.string().optional().default(''),
  TWILIO_WHATSAPP_NUMBER: z.string().optional().default(''),
  PLATFORM_COMMISSION_RATE: z.coerce.number().min(0).max(0.5).default(0.04),
  DEFAULT_BUILDING_DELIVERY_FEE: z.coerce.number().min(0).default(15),
});

const parsedEnv = environmentSchema.parse(process.env);

if (
  parsedEnv.NODE_ENV === 'production' &&
  (parsedEnv.JWT_SECRET.includes('replace-with') ||
    parsedEnv.QR_SIGNING_SECRET.includes('replace-with') ||
    parsedEnv.JWT_SECRET.includes('local-dev'))
) {
  throw new Error('Production deployment requires dedicated non-default JWT_SECRET and QR_SIGNING_SECRET');
}

export const env = {
  ...parsedEnv,
  allowedOriginsList: parsedEnv.ALLOWED_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
} as const;

export const integrationFlags = {
  supabaseConfigured: Boolean(env.SUPABASE_URL && env.SUPABASE_ANON_KEY),
  razorpayConfigured: Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET),
  cloudinaryConfigured: Boolean(
    env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET
  ),
  firebaseConfigured: Boolean(
    env.FIREBASE_PROJECT_ID && env.FIREBASE_CLIENT_EMAIL && env.FIREBASE_PRIVATE_KEY
  ),
  googleMapsConfigured: Boolean(env.GOOGLE_MAPS_API_KEY),
  emailConfigured: Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS),
  smsConfigured: Boolean(
    env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_PHONE_NUMBER
  ),
  whatsappConfigured: Boolean(
    env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_WHATSAPP_NUMBER
  ),
  redisConfigured: Boolean(env.REDIS_URL),
} as const;
