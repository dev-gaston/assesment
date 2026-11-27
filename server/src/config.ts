import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  /** Path to the SQLite file. ":memory:" is used by the test-suite. */
  DATABASE_PATH: z.string().default('./data/ajaia-docs.db'),
  /** Directory containing the built client. Served as static assets in production. */
  CLIENT_DIST: z.string().optional(),
  /** Seed demo users + a sample shared document on boot when the DB is empty. */
  SEED_DEMO_DATA: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  /** Defaults to true in production. Override only for plain-HTTP local runs. */
  COOKIE_SECURE: z.enum(['true', 'false']).optional(),
  SESSION_TTL_DAYS: z.coerce.number().int().positive().default(14),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

export type Config = z.infer<typeof EnvSchema> & { cookieSecure: boolean };

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid environment configuration:\n${z.prettifyError(parsed.error)}`);
  }
  const cookieSecure = parsed.data.COOKIE_SECURE
    ? parsed.data.COOKIE_SECURE === 'true'
    : parsed.data.NODE_ENV === 'production';
  return { ...parsed.data, cookieSecure };
}

/** Limits are product decisions, so they live in one place. */
export const LIMITS = {
  titleMaxLength: 200,
  contentMaxBytes: 2 * 1024 * 1024,
  uploadMaxBytes: 5 * 1024 * 1024,
  sessionCookieName: 'ajaia_session',
} as const;
