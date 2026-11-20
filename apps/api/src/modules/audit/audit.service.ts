import { Injectable } from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import type { RequestContext } from '../../common/context/request-context.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';

export interface AuditEntry {
  action: string;
  entityType: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  metadata?: Record<string, unknown>;
  /** Defaults to the request's tenant. Required outside tenant-scoped requests. */
  tenantId?: string;
  branchId?: string | null;
}

/** Minimal surface shared by PrismaClient and interactive transaction clients. */
interface AuditWriter {
  auditLog: { create(args: { data: Prisma.AuditLogUncheckedCreateInput }): Promise<unknown> };
}

const toJson = (value: unknown): Prisma.InputJsonValue | undefined =>
  value === undefined ? undefined : (JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue);

/**
 * Append-only audit trail. Pass the transaction client when auditing a write so
 * the audit row commits or rolls back together with the change it describes.
 */
@Injectable()
export class AuditService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cls: ClsService<RequestContext>,
  ) {}

  async record(entry: AuditEntry, tx?: AuditWriter): Promise<void> {
    const tenantId = entry.tenantId ?? this.cls.get('tenantId');
    if (!tenantId) throw new Error('Audit entry requires a tenant');
    const writer: AuditWriter = tx ?? this.prisma;
    await writer.auditLog.create({
      data: {
        tenantId,
        branchId:
          entry.branchId !== undefined ? entry.branchId : (this.cls.get('branchId') ?? null),
        actorUserId: this.cls.get('userId') ?? null,
        deviceId: this.cls.get('deviceId') ?? null,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        before: toJson(entry.before),
        after: toJson(entry.after),
        metadata: toJson(entry.metadata),
        ipAddress: this.cls.get('ip') ?? null,
        userAgent: this.cls.get('userAgent') ?? null,
        requestId: this.cls.getId() ?? null,
      },
    });
  }
}
