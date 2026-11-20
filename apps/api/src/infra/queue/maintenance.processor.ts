import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service.js';
import { MAINTENANCE_QUEUE, MaintenanceJob } from './queue.constants.js';

@Processor(MAINTENANCE_QUEUE)
export class MaintenanceProcessor extends WorkerHost implements OnApplicationBootstrap {
  private readonly logger = new Logger(MaintenanceProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue(MAINTENANCE_QUEUE) private readonly queue: Queue,
  ) {
    super();
  }

  async onApplicationBootstrap(): Promise<void> {
    // Idempotent: re-registering a scheduler with the same id updates it.
    await this.queue.upsertJobScheduler(
      MaintenanceJob.PurgeExpiredIdempotency,
      { every: 60 * 60 * 1000 },
      {
        name: MaintenanceJob.PurgeExpiredIdempotency,
        opts: { removeOnComplete: 100, removeOnFail: 500 },
      },
    );
  }

  async process(job: Job): Promise<unknown> {
    switch (job.name) {
      case MaintenanceJob.PurgeExpiredIdempotency: {
        const { count } = await this.prisma.idempotencyRecord.deleteMany({
          where: { expiresAt: { lt: new Date() } },
        });
        this.logger.log(`Purged ${count} expired idempotency records`);
        return { count };
      }
      default:
        this.logger.warn(`Unknown maintenance job: ${job.name}`);
        return null;
    }
  }
}
