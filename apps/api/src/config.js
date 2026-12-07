// Environment variables, checked once at startup so a missing value fails loudly.
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.string().default('development'),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required (Supabase pooler connection string)'),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  MOCK_OTP: z.string().default('123456'),
  TICK_SECRET: z.string().min(8).optional(),
  // Comma-separated list of allowed browser origins for the admin panel ("*" allows all).
  ADMIN_ORIGIN: z.string().default('*'),
  // Public base URL of this API, used to build the hosted checkout page link.
  PUBLIC_API_URL: z.string().default('http://localhost:4000'),
  // Razorpay test mode (needed from Phase 2).
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  // Supabase Storage for proof photos (optional).
  SUPABASE_URL: z.string().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const problems = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
  throw new Error(`Invalid environment configuration:\n${problems}`);
}

export const config = parsed.data;
