import { Controller, Get, Query } from '@nestjs/common';
import { paginationQuerySchema, PERMISSIONS } from '@restopilot/shared';
import { z } from 'zod';
import { ZodPipe } from '../../common/http/zod.pipe.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { RequirePermissions, TenantScoped } from '../access/decorators.js';

const auditQuerySchema = paginationQuerySchema.extend({
  // The cursor is compared against a uuid column; anything else would fail in PostgreSQL.
  cursor: z.uuid().optional(),
  entityType: z.string().max(60).optional(),
  entityId: z.string().max(60).optional(),
  actorUserId: z.string().max(60).optional(),
});

@Controller('audit-logs')
@TenantScoped()
export class AuditController {
  constructor(private readonly prisma: PrismaService) {}

  /** Newest first; ids are UUIDv7 so `id < cursor` pages backwards in time. */
  @Get()
  @RequirePermissions(PERMISSIONS.AUDIT_READ)
  async list(@Query(new ZodPipe(auditQuerySchema)) query: z.infer<typeof auditQuerySchema>) {
    const items = await this.prisma.scoped().auditLog.findMany({
      where: {
        entityType: query.entityType,
        entityId: query.entityId,
        actorUserId: query.actorUserId,
        ...(query.cursor ? { id: { lt: query.cursor } } : {}),
      },
      orderBy: { id: 'desc' },
      take: query.limit + 1,
    });
    const hasMore = items.length > query.limit;
    const page = hasMore ? items.slice(0, query.limit) : items;
    return { items: page, nextCursor: hasMore ? (page.at(-1)?.id ?? null) : null };
  }
}
