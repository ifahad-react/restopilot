import { BadRequestException, Injectable } from '@nestjs/common';
import { type CreateRoleInput, type UpdateRoleInput } from '@restopilot/shared';
import { assertVersionedUpdate } from '../../common/db/optimistic.js';
import { notFound } from '../../common/http/errors.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AccessContext } from '../access/access-context.service.js';
import { AuditService } from '../audit/audit.service.js';

@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessContext,
    private readonly audit: AuditService,
  ) {}

  list() {
    return this.prisma.scoped().role.findMany({
      orderBy: [{ isSystem: 'desc' }, { createdAt: 'asc' }],
      include: { _count: { select: { assignments: true } } },
    });
  }

  async create(input: CreateRoleInput) {
    this.access.assertCanGrant(input.permissions);
    return this.prisma.scoped().$transaction(async (tx) => {
      const role = await tx.role.create({
        data: {
          tenantId: this.access.tenantId,
          key: input.key,
          nameAr: input.name.ar,
          nameEn: input.name.en,
          permissions: [...new Set(input.permissions)],
        },
      });
      await this.audit.record(
        { action: 'role.created', entityType: 'Role', entityId: role.id, after: role },
        tx,
      );
      return role;
    });
  }

  async update(id: string, input: UpdateRoleInput) {
    if (input.permissions) this.access.assertCanGrant(input.permissions);
    return this.prisma.scoped().$transaction(async (tx) => {
      const before = await tx.role.findUnique({ where: { id } });
      if (!before) throw notFound('Role');
      // Editing a role changes the access of everyone assigned to it.
      this.access.assertCanGrant(before.permissions);
      if (before.key === 'owner' && input.permissions) {
        throw new BadRequestException({
          code: 'SYSTEM_ROLE_LOCKED',
          message: 'Owner permissions cannot be changed',
        });
      }
      if (before.isSystem && input.name) {
        throw new BadRequestException({
          code: 'SYSTEM_ROLE_LOCKED',
          message: 'System roles cannot be renamed',
        });
      }
      const result = await tx.role.updateMany({
        where: { id, version: input.version },
        data: {
          nameAr: input.name?.ar,
          nameEn: input.name ? (input.name.en ?? null) : undefined,
          permissions: input.permissions ? [...new Set(input.permissions)] : undefined,
          version: { increment: 1 },
        },
      });
      await assertVersionedUpdate('Role', result, async () => before);
      const after = await tx.role.findUniqueOrThrow({ where: { id } });
      await this.audit.record(
        { action: 'role.updated', entityType: 'Role', entityId: id, before, after },
        tx,
      );
      return after;
    });
  }

  async remove(id: string) {
    return this.prisma.scoped().$transaction(async (tx) => {
      const role = await tx.role.findUnique({ where: { id } });
      if (!role) throw notFound('Role');
      this.access.assertCanGrant(role.permissions);
      if (role.isSystem) {
        throw new BadRequestException({
          code: 'SYSTEM_ROLE_LOCKED',
          message: 'System roles cannot be deleted',
        });
      }
      await tx.role.delete({ where: { id } });
      await this.audit.record(
        { action: 'role.deleted', entityType: 'Role', entityId: id, before: role },
        tx,
      );
    });
  }
}
