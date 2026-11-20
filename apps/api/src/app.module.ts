import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import type { Request } from 'express';
import type { Redis } from 'ioredis';
import { ClsModule } from 'nestjs-cls';
import { LoggerModule } from 'nestjs-pino';
import { HEADERS, isUuid, uuidv7 } from '@restopilot/shared';
import { AllExceptionsFilter } from './common/http/all-exceptions.filter.js';
import { env } from './config/env.js';
import { PrismaModule } from './infra/prisma/prisma.module.js';
import { QueueModule } from './infra/queue/queue.module.js';
import { RealtimeModule } from './infra/realtime/realtime.module.js';
import { REDIS, RedisModule } from './infra/redis/redis.module.js';
import { RedisThrottlerStorage } from './infra/throttler/redis-throttler.storage.js';
import { AccessGuard } from './modules/access/access.guard.js';
import { AccessModule } from './modules/access/access.module.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { AuthGuard } from './modules/auth/auth.guard.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { BranchesModule } from './modules/branches/branches.module.js';
import { DevicesModule } from './modules/devices/devices.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { IdempotencyInterceptor } from './modules/idempotency/idempotency.interceptor.js';
import { MembersModule } from './modules/members/members.module.js';
import { RolesModule } from './modules/roles/roles.module.js';
import { TenantsModule } from './modules/tenants/tenants.module.js';

const requestIdOf = (req: Request): string => {
  const incoming = req.headers[HEADERS.requestId];
  return typeof incoming === 'string' && isUuid(incoming) ? incoming : uuidv7();
};

@Module({
  imports: [
    // Request-scoped context (request id, user, tenant, branch) via AsyncLocalStorage.
    ClsModule.forRoot({
      global: true,
      middleware: {
        mount: true,
        generateId: true,
        idGenerator: (req: Request) => requestIdOf(req),
        setup: (cls, req: Request) => {
          cls.set('ip', req.ip);
          cls.set('userAgent', req.headers['user-agent']);
        },
      },
    }),
    // Structured JSON logs; secrets and cookies are redacted.
    LoggerModule.forRoot({
      pinoHttp: {
        level: env.LOG_LEVEL,
        genReqId: (req) => requestIdOf(req as Request),
        redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
        transport:
          env.NODE_ENV === 'development'
            ? { target: 'pino-pretty', options: { singleLine: true } }
            : undefined,
        autoLogging: { ignore: (req) => (req.url ?? '').startsWith('/api/v1/health') },
      },
    }),
    RedisModule,
    ThrottlerModule.forRootAsync({
      inject: [REDIS],
      useFactory: (redis: Redis) => ({
        throttlers: [{ name: 'default', ttl: 60_000, limit: env.RATE_LIMIT_PER_MINUTE }],
        storage: new RedisThrottlerStorage(redis),
      }),
    }),
    PrismaModule,
    QueueModule,
    RealtimeModule,
    AuthModule,
    AccessModule,
    AuditModule,
    HealthModule,
    TenantsModule,
    BranchesModule,
    RolesModule,
    MembersModule,
    DevicesModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    // Order matters: rate limit → authenticate → tenant/branch access.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: AccessGuard },
    { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
  ],
})
export class AppModule {}
