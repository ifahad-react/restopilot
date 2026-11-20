import { Injectable } from '@nestjs/common';
import { PERMISSIONS, type CreateBranchInput, type UpdateBranchInput } from '@restopilot/shared';
import { assertVersionedUpdate } from '../../common/db/optimistic.js';
import { notFound } from '../../common/http/errors.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AccessContext } from '../access/access-context.service.js';
import { AuditService } from '../audit/audit.service.js';

@Injectable()
export class BranchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessContext,
    private readonly audit: AuditService,
  ) {}

  /** Branches the caller can work in. */
  async list() {
    const allowed = this.access.branches();
    return this.prisma.scoped().branch.findMany({
      where: allowed === 'all' ? {} : { id: { in: [...allowed] } },
      orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }],
    });
  }

  async get(id: string) {
    this.access.assert(PERMISSIONS.BRANCH_READ, id);
    const branch = await this.prisma.scoped().branch.findUnique({ where: { id } });
    if (!branch) throw notFound('Branch');
    return branch;
  }

  async create(input: CreateBranchInput) {
    return this.prisma.scoped().$transaction(async (tx) => {
      const branch = await tx.branch.create({
        data: {
          id: input.id,
          tenantId: this.access.tenantId,
          code: input.code,
          nameAr: input.name.ar,
          nameEn: input.name.en,
          phone: input.phone,
          address: input.address,
          city: input.city,
          timezone: input.timezone,
        },
      });
      await this.audit.record(
        {
          action: 'branch.created',
          entityType: 'Branch',
          entityId: branch.id,
          branchId: branch.id,
          after: branch,
        },
        tx,
      );
      return branch;
    });
  }

  async update(id: string, input: UpdateBranchInput) {
    this.access.assert(PERMISSIONS.BRANCH_UPDATE, id);
    return this.prisma.scoped().$transaction(async (tx) => {
      const before = await tx.branch.findUnique({ where: { id } });
      const result = await tx.branch.updateMany({
        where: { id, version: input.version },
        data: {
          nameAr: input.name?.ar,
          nameEn: input.name ? (input.name.en ?? null) : undefined,
          phone: input.phone,
          address: input.address,
          city: input.city,
          isActive: input.isActive,
          version: { increment: 1 },
        },
      });
      await assertVersionedUpdate('Branch', result, async () => before);
      const after = await tx.branch.findUniqueOrThrow({ where: { id } });
      await this.audit.record(
        {
          action: 'branch.updated',
          entityType: 'Branch',
          entityId: id,
          branchId: id,
          before,
          after,
        },
        tx,
      );
      return after;
    });
  }
}
