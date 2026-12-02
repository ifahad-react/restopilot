import { ConflictException, NotFoundException } from '@nestjs/common';
import { SYSTEM_ROLES, type CreateTenantInput } from '@restopilot/shared';
import type { RequestContext } from '../../common/context/request-context.js';
import { AccessContext } from '../access/access-context.service.js';

vi.hoisted(() => {
  process.env.DATABASE_URL ??= 'postgresql://restopilot:restopilot@localhost:5432/restopilot';
  process.env.REDIS_URL ??= 'redis://localhost:6379';
  process.env.BETTER_AUTH_SECRET ??= 'test-secret-test-secret-test-secret-123';
  process.env.BETTER_AUTH_URL ??= 'http://localhost:4000';
  process.env.WEB_ORIGIN ??= 'http://localhost:3000';
});

const { TenantsService } = await import('./tenants.service.js');

const TENANT = '0190a000-0000-7000-8000-000000000001';
const USER = 'user-1';

const input: CreateTenantInput = {
  id: TENANT,
  slug: 'al-qahwa',
  name: { ar: 'القهوة', en: 'Al Qahwa' },
  vatNumber: '300000000000003',
  defaultLocale: 'ar',
  firstBranch: { code: 'RUH-01', name: { ar: 'الرياض', en: 'Riyadh' } },
};

interface Setup {
  /** Tenant row returned by lookups; `null` means it does not exist. */
  existing?: Record<string, unknown> | null;
  /** Rows touched by the versioned update. */
  updated?: number;
}

function setup(options: Setup = {}) {
  const values: Partial<RequestContext> = { tenantId: TENANT, userId: USER };
  const access = new AccessContext({ get: (key: keyof RequestContext) => values[key] } as never);

  const existing =
    options.existing === undefined
      ? { id: TENANT, nameAr: 'القهوة', vatNumber: null, version: 2 }
      : options.existing;
  const tx = {
    tenant: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        ...data,
        version: 1,
      })),
      findUnique: vi.fn(async () => existing),
      updateMany: vi.fn(async (_args: { data: Record<string, unknown> }) => ({
        count: options.updated ?? 1,
      })),
      findUniqueOrThrow: vi.fn(async () => ({ ...existing, nameAr: 'محدث', version: 3 })),
    },
    role: { create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => data) },
    branch: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'branch-1',
        ...data,
      })),
    },
    membership: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'membership-1',
        ...data,
      })),
    },
    roleAssignment: { create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => data) },
  };
  const prisma = {
    $transaction: vi.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
    tenant: { findUnique: vi.fn(async () => existing) },
  };
  const audit = { record: vi.fn(async () => undefined) };
  const service = new TenantsService(prisma as never, access, audit as never);
  return { service, prisma, tx, audit };
}

describe('TenantsService', () => {
  describe('create', () => {
    it('uses the client-generated id for the tenant and all its rows', async () => {
      const { service, tx } = setup();
      const result = await service.create(USER, input);

      expect(result.tenant.id).toBe(TENANT);
      expect(tx.tenant.create).toHaveBeenCalledWith({
        data: {
          id: TENANT,
          slug: 'al-qahwa',
          nameAr: 'القهوة',
          nameEn: 'Al Qahwa',
          vatNumber: '300000000000003',
          crNumber: undefined,
          defaultLocale: 'ar',
        },
      });
      for (const call of [
        ...tx.role.create.mock.calls,
        ...tx.branch.create.mock.calls,
        ...tx.membership.create.mock.calls,
        ...tx.roleAssignment.create.mock.calls,
      ]) {
        expect(call[0].data.tenantId).toBe(TENANT);
      }
    });

    it('generates a UUIDv7 id when the client sends none', async () => {
      const { service, tx } = setup();
      const result = await service.create(USER, { ...input, id: undefined });

      expect(result.tenant.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab]/);
      expect(tx.membership.create.mock.calls[0]?.[0].data.tenantId).toBe(result.tenant.id);
    });

    it('seeds every system role as a locked system role with its permissions', async () => {
      const { service, tx } = setup();
      await service.create(USER, input);

      expect(tx.role.create).toHaveBeenCalledTimes(SYSTEM_ROLES.length);
      for (const role of SYSTEM_ROLES) {
        const call = tx.role.create.mock.calls.find((c) => c[0].data.key === role.key);
        expect(call?.[0].data).toMatchObject({
          isSystem: true,
          nameAr: role.name.ar,
          nameEn: role.name.en,
          permissions: [...role.permissions],
        });
      }
    });

    it('creates the first branch from the onboarding input', async () => {
      const { service, tx } = setup();
      const result = await service.create(USER, input);

      expect(tx.branch.create).toHaveBeenCalledWith({
        data: { tenantId: TENANT, code: 'RUH-01', nameAr: 'الرياض', nameEn: 'Riyadh' },
      });
      expect(result.branch.id).toBe('branch-1');
    });

    it('makes the caller the owner with a tenant-wide owner role assignment', async () => {
      const { service, tx } = setup();
      const result = await service.create(USER, input);

      expect(tx.membership.create).toHaveBeenCalledWith({
        data: { tenantId: TENANT, userId: USER, isOwner: true },
      });
      const ownerRole = tx.role.create.mock.calls.find((c) => c[0].data.key === 'owner')![0].data;
      expect(tx.roleAssignment.create).toHaveBeenCalledWith({
        data: {
          tenantId: TENANT,
          membershipId: 'membership-1',
          roleId: ownerRole.id,
          branchId: null,
        },
      });
      expect(result.membershipId).toBe('membership-1');
    });

    it('records the creation audit inside the onboarding transaction', async () => {
      const { service, tx, audit } = setup();
      const result = await service.create(USER, input);

      expect(audit.record).toHaveBeenCalledWith(
        {
          tenantId: TENANT,
          branchId: null,
          action: 'tenant.created',
          entityType: 'Tenant',
          entityId: TENANT,
          after: result.tenant,
        },
        tx,
      );
    });

    it('does not record an audit entry when a step of onboarding fails', async () => {
      const { service, tx, audit } = setup();
      tx.branch.create.mockRejectedValueOnce(new Error('duplicate code'));

      await expect(service.create(USER, input)).rejects.toThrow('duplicate code');
      expect(tx.membership.create).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });
  });

  describe('current', () => {
    it('reads the tenant from the request context', async () => {
      const { service, prisma } = setup();
      await expect(service.current()).resolves.toMatchObject({ id: TENANT });
      expect(prisma.tenant.findUnique).toHaveBeenCalledWith({ where: { id: TENANT } });
    });

    it('returns 404 when the tenant no longer exists', async () => {
      const { service } = setup({ existing: null });
      await expect(service.current()).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('update', () => {
    it('applies a versioned update to the current tenant and audits before/after', async () => {
      const { service, tx, audit } = setup();
      const after = await service.update({ version: 2, name: { ar: 'محدث' }, vatNumber: null });

      expect(tx.tenant.updateMany).toHaveBeenCalledWith({
        where: { id: TENANT, version: 2 },
        data: {
          nameAr: 'محدث',
          nameEn: null,
          vatNumber: null,
          crNumber: undefined,
          defaultLocale: undefined,
          version: { increment: 1 },
        },
      });
      expect(audit.record).toHaveBeenCalledWith(
        {
          action: 'tenant.updated',
          entityType: 'Tenant',
          entityId: TENANT,
          before: expect.objectContaining({ version: 2 }),
          after,
        },
        tx,
      );
    });

    it('leaves the names untouched when no name is sent', async () => {
      const { service, tx } = setup();
      await service.update({ version: 2, defaultLocale: 'en' });

      const data = tx.tenant.updateMany.mock.calls[0]![0].data;
      expect(data.nameAr).toBeUndefined();
      expect(data.nameEn).toBeUndefined();
      expect(data.defaultLocale).toBe('en');
    });

    it('returns 409 on a stale version without auditing', async () => {
      const { service, audit } = setup({ updated: 0 });
      await expect(service.update({ version: 1 })).rejects.toBeInstanceOf(ConflictException);
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('returns 404 when the tenant is gone without auditing', async () => {
      const { service, audit } = setup({ existing: null, updated: 0 });
      await expect(service.update({ version: 2 })).rejects.toBeInstanceOf(NotFoundException);
      expect(audit.record).not.toHaveBeenCalled();
    });
  });
});
