import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import type { Redis } from 'ioredis';
import { uuidv7 } from '@restopilot/shared';
import { env } from '../../config/env.js';
import type { PrismaService } from '../../infra/prisma/prisma.service.js';

export const AUTH_BASE_PATH = '/api/auth';

export function createAuth(prisma: PrismaService, redis: Redis) {
  return betterAuth({
    appName: 'RestoPilot',
    baseURL: env.BETTER_AUTH_URL,
    basePath: AUTH_BASE_PATH,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: env.WEB_ORIGIN,
    database: prismaAdapter(prisma, { provider: 'postgresql' }),
    // Sessions and auth rate-limit counters are cached in Redis so every
    // API instance shares them; the database remains the source of truth.
    secondaryStorage: {
      get: (key) => redis.get(`auth:${key}`),
      getAndDelete: (key) => redis.getdel(`auth:${key}`),
      increment: async (key, ttl) => {
        // INCR + EXPIRE NX: the TTL is only set when the counter is created.
        const [[, value]] = (await redis
          .multi()
          .incr(`auth:${key}`)
          .expire(`auth:${key}`, ttl, 'NX')
          .exec()) as [[Error | null, number], [Error | null, number]];
        return value;
      },
      set: async (key, value, ttl) => {
        if (ttl) await redis.set(`auth:${key}`, value, 'EX', ttl);
        else await redis.set(`auth:${key}`, value);
      },
      delete: async (key) => {
        await redis.del(`auth:${key}`);
      },
    },
    session: {
      storeSessionInDatabase: true,
      expiresIn: 60 * 60 * 24 * 7, // 7 days
      updateAge: 60 * 60 * 24, // refresh daily
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
    },
    user: {
      additionalFields: {
        locale: { type: 'string', required: false, defaultValue: 'ar', input: true },
      },
    },
    rateLimit: {
      enabled: env.NODE_ENV !== 'test',
      storage: 'secondary-storage',
      window: 60,
      max: 100,
      customRules: {
        '/sign-in/email': { window: 60, max: 10 },
        '/sign-up/email': { window: 60, max: 5 },
      },
    },
    advanced: {
      useSecureCookies: env.NODE_ENV === 'production',
      database: { generateId: () => uuidv7() },
      ipAddress: { ipAddressHeaders: ['x-forwarded-for', 'x-real-ip'] },
    },
    telemetry: { enabled: false },
  });
}

export type Auth = ReturnType<typeof createAuth>;
export type AuthSession = NonNullable<Awaited<ReturnType<Auth['api']['getSession']>>>;
