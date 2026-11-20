import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { Redis } from 'ioredis';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { REDIS } from '../../infra/redis/redis.module.js';
import { Public } from '../auth/decorators.js';

@Controller('health')
@Public()
@SkipThrottle()
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  /** Liveness: the process is up. */
  @Get('live')
  live() {
    return { status: 'ok' };
  }

  /** Readiness: dependencies are reachable. Used by Docker/Nginx health checks. */
  @Get('ready')
  async ready() {
    const [db, cache] = await Promise.allSettled([
      this.prisma.$queryRaw`SELECT 1`,
      this.redis.ping(),
    ]);
    const checks = { database: db.status === 'fulfilled', redis: cache.status === 'fulfilled' };
    if (!checks.database || !checks.redis) {
      throw new ServiceUnavailableException({
        code: 'NOT_READY',
        message: 'Dependencies unavailable',
        details: checks,
      });
    }
    return { status: 'ok', checks };
  }
}
