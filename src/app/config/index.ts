import path from 'path';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: path.join(process.cwd(), '.env') });

export const DEV_DEFAULT_JWT_SECRET =
  'dev-event-ticketing-jwt-secret-key-2026-corecraft';

const envSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'production', 'test'])
      .default('development'),
    PORT: z.coerce.number().int().positive().default(5000),
    DATABASE_URL: z
      .string()
      .min(1)
      .default(
        'postgresql://postgres:postgres@localhost:5432/ticketing_db?schema=public',
      ),
    REDIS_URL: z.string().min(1).default('redis://localhost:6379'),
    JWT_TOKEN_SECRET: z.string().min(16).default(DEV_DEFAULT_JWT_SECRET),
    JWT_TOKEN_EXPIRES_IN: z.string().min(1).default('7d'),
    PASSWORD_SALT_ROUNDS: z.coerce.number().int().min(4).max(14).default(10),
    RESERVATION_TTL_MINUTES: z.coerce.number().positive().default(10),
    PLATFORM_FEE_RATE: z.coerce.number().min(0).max(1).default(0.1),
    CLIENT_URL: z.string().default('http://localhost:5173'),
  })
  .superRefine((data, ctx) => {
    if (
      data.NODE_ENV === 'production' &&
      data.JWT_TOKEN_SECRET === DEV_DEFAULT_JWT_SECRET
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_TOKEN_SECRET'],
        message:
          'JWT_TOKEN_SECRET must be explicitly set to a strong secret in production',
      });
    }
  });

export function parseEnv(env: NodeJS.ProcessEnv) {
  const parsed = envSchema.parse(env);
  return {
    node_env: parsed.NODE_ENV,
    port: parsed.PORT,
    database_url: parsed.DATABASE_URL,
    redis_url: parsed.REDIS_URL,
    jwt_token_secret: parsed.JWT_TOKEN_SECRET,
    jwt_token_expires_in: parsed.JWT_TOKEN_EXPIRES_IN,
    password_salt_rounds: parsed.PASSWORD_SALT_ROUNDS,
    reservation_ttl_minutes: parsed.RESERVATION_TTL_MINUTES,
    platform_fee_rate: parsed.PLATFORM_FEE_RATE,
    client_url: parsed.CLIENT_URL,
  };
}

export default parseEnv(process.env);
