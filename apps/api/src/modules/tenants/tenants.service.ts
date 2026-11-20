import { Injectable } from '@nestjs/common';
import {
  SYSTEM_ROLES,
  uuidv7,
  type CreateTenantInput,
  type UpdateTenantInput,
} from '@restopilot/shared';
import { assertVersionedUpdate } from '../../common/db/optimistic.js';
import { notFound } from '../../common/http/errors.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AccessContext } from '../access/access-context.service.js';
import { AuditService } from '../audit/audit.service.js';

@Injectable()
export class TenantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessContext,
    private readonly audit: AuditService,
  ) {}

  /**
   * Onboarding: creates the tenant, its system roles, the first branch and the
   * caller's owner membership in one transaction.
   */
  async create(userId: string, input: CreateTenantInput) {
    const tenantId = input.id ?? uuidv7();
    return this.prisma.$transaction(async (base) => {
      const tenant = await base.tenant.create({
        data: {
          id: tenantId,
          slug: input.slug,
          nameAr: input.name.ar,
          nameEn: input.name.en,
          vatNumber: input.vatNumber,
          crNumber: input.crNumber,
          defaultLocale: input.defaultLocale,
        },
      });

      const roleIds = new Map<string, string>();
      for (const role of SYSTEM_ROLES) {
        const id = uuidv7();
        roleIds.set(role.key, id);
        await base.role.create({
          data: {
            id,
            tenantId,
            key: role.key,
            nameAr: role.name.ar,
            nameEn: role.name.en,
            isSystem: true,
            permissions: [...role.permissions],
          },
        });
      }

      const branch = await base.branch.create({
        data: {
          tenantId,
          code: input.firstBranch.code,
          nameAr: input.firstBranch.name.ar,
          nameEn: input.firstBranch.name.en,
        },
      });

      const membership = await base.membership.create({
        data: { tenantId, userId, isOwner: true },
      });
      await base.roleAssignment.create({
        data: {
          tenantId,
          membershipId: membership.id,
          roleId: roleIds.get('owner')!,
          branchId: null,
        },
      });

      await this.audit.record(
        {
          tenantId,
          branchId: null,
          action: 'tenant.created',
          entityType: 'Tenant',
          entityId: tenantId,
          after: tenant,
        },
        base,
      );
      return { tenant, branch, membershipId: membership.id };
    });
  }

  async current() {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: this.access.tenantId } });
    if (!tenant) throw notFound('Tenant');
    return tenant;
  }

  async update(input: UpdateTenantInput) {
    const tenantId = this.access.tenantId;
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.tenant.findUnique({ where: { id: tenantId } });
      const result = await tx.tenant.updateMany({
        where: { id: tenantId, version: input.version },
        data: {
          nameAr: input.name?.ar,
          nameEn: input.name ? (input.name.en ?? null) : undefined,
          vatNumber: input.vatNumber,
          crNumber: input.crNumber,
          defaultLocale: input.defaultLocale,
          version: { increment: 1 },
        },
      });
      await assertVersionedUpdate('Tenant', result, async () => before);
      const after = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId } });
      await this.audit.record(
        { action: 'tenant.updated', entityType: 'Tenant', entityId: tenantId, before, after },
        tx,
      );
      return after;
    });
  }
}
