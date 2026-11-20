import { Global, Module } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { REDIS } from '../../infra/redis/redis.module.js';
import { createAuth } from './auth.js';
import { AUTH } from './auth.constants.js';
import { MeController } from './me.controller.js';

@Global()
@Module({
  controllers: [MeController],
  providers: [
    {
      provide: AUTH,
      inject: [PrismaService, REDIS],
      useFactory: (prisma: PrismaService, redis: Redis) => createAuth(prisma, redis),
    },
  ],
  exports: [AUTH],
})
export class AuthModule {}
