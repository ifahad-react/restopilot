import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { env } from '../../config/env.js';
import { MAINTENANCE_QUEUE } from './queue.constants.js';
import { MaintenanceProcessor } from './maintenance.processor.js';
import { redisConnectionFromUrl } from './redis-connection.js';

@Module({
  imports: [
    BullModule.forRoot({
      connection: redisConnectionFromUrl(env.REDIS_URL),
      prefix: 'restopilot',
    }),
    BullModule.registerQueue({ name: MAINTENANCE_QUEUE }),
  ],
  providers: [MaintenanceProcessor],
  exports: [BullModule],
})
export class QueueModule {}
