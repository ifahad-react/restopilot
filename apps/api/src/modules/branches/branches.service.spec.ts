import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { PERMISSIONS } from '@restopilot/shared';
import type { AccessAssignment, RequestContext } from '../../common/context/request-context.js';
import { AccessContext } from '../access/access-context.service.js';

vi.hoisted(() => {
  process.env.DATABASE_URL ??= 'postgresql://restopilot:restopilot@localhost:5432/restopilot';
  process.env.REDIS_URL ??= 'redis://localhost:6379';
  process.env.BETTER_AUTH_SECRET ??= 'test-secret-test-secret-test-secret-123';
  process.env.BETTER_AUTH_URL ??= 'http://localhost:4000';
  process.env.WEB_ORIGIN ??= 'http://localhost:3000';
});

const { BranchesService } = await import('./branches.service.js');

const TENANT = '0190a000-0000-7000-8000-000000000001';
const BRANCH_A = '0190a000-0000-7000-8000-0000000000a1';
const BRANCH_B = '0190a000-0000-7000-8000-0000000000b1';

interface Setup {
  isOwner?: boolean;
  assignments?: AccessAssignment[];
  /** Branch row returned by lookups; `null` means it does not exist. */
  existing?: Record<string, unknown> | null;
  /** Rows touched by the versioned update. */
  updated?: number;
}

function setup(options: Setup = {}) {
  const values: Partial<RequestContext> = {
    tenantId: TENANT,
    userId: 'caller',
    branchId: BRANCH_A,
    isOwner: options.isOwner ?? true,
    assignments: options.assignments ?? [],
  };
  const access = new AccessContext({ get: (key: keyof RequestContext) => values[key] } as never);

  const existing =
    options.existing === undefined
      ? { id: BRANCH_A, tenantId: TENANT, nameAr: 'الفرع', version: 3 }
      : options.existing;
  const tx = {
    branch: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        ...data,
        version: 1,
      })),
      findUnique: vi.fn(async () => existing),
      updateMany: vi.fn(async () => ({ count: options.updated ?? 1 })),
      findUniqueOrThrow: vi.fn(async () => ({ ...existing, nameAr: 'محدث', version: 4 })),
    },
  };
  const scoped = {
    $transaction: vi.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
    branch: {
      findMany: vi.fn(async () => []),
      findUnique: vi.fn(async () => existing),
    },
  };
  const prisma = { scoped: vi.fn(() => scoped) };
  const audit = { record: vi.fn(async () => undefined) };
  const service = new BranchesService(prisma as never, access, audit as never);
  return { service, scoped, tx, audit };
}

const member = (assignments: Array<[string | null, string[]]>): Setup => ({
  isOwner: false,
  assignments: assignments.map(([branchId, permissions], i) => ({
    roleId: `role-${i}`,
    roleKey: 'custom',
    branchId,
    permissions,
  })),
});

describe('BranchesService', () => {
  describe('list', () => {
    it('lists every tenant branch for a tenant-wide caller', async () => {
      const { service, scoped } = setup();
      await service.list();

      expect(scoped.branch.findMany).toHaveBeenCalledWith({
        where: {},
        orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }],
      });
    });

    it('limits a branch-scoped caller to the branches they are assigned to', async () => {
      const { service, scoped } = setup(
        member([
          [BRANCH_A, [PERMISSIONS.BRANCH_READ]],
          [BRANCH_B, [PERMISSIONS.DEVICE_READ]],
        ]),
      );
      await service.list();

      expect(scoped.branch.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: { in: [BRANCH_A, BRANCH_B] } } }),
      );
    });
  });

  describe('get', () => {
    it('returns a branch the caller may read', async () => {
      const { service, scoped } = setup(member([[BRANCH_A, [PERMISSIONS.BRANCH_READ]]]));

      await expect(service.get(BRANCH_A)).resolves.toMatchObject({ id: BRANCH_A });
      expect(scoped.branch.findUnique).toHaveBeenCalledWith({ where: { id: BRANCH_A } });
    });

    it('refuses a branch the caller is not assigned to without reading it', async () => {
      const { service, scoped } = setup(member([[BRANCH_A, [PERMISSIONS.BRANCH_READ]]]));

      await expect(service.get(BRANCH_B)).rejects.toBeInstanceOf(ForbiddenException);
      expect(scoped.branch.findUnique).not.toHaveBeenCalled();
    });

    it('returns 404 when the branch does not exist in the tenant', async () => {
      const { service } = setup({ existing: null });

      await expect(service.get(BRANCH_B)).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('create', () => {
    it('creates the branch under the caller tenant and audits in the same transaction', async () => {
      const { service, tx, audit } = setup();
      const branch = await service.create({
        id: BRANCH_B,
        code: 'RYD-2',
        name: { ar: 'فرع الملقا', en: 'Malqa' },
        timezone: 'Asia/Riyadh',
      } as never);

      expect(tx.branch.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          id: BRANCH_B,
          tenantId: TENANT,
          code: 'RYD-2',
          nameAr: 'فرع الملقا',
          nameEn: 'Malqa',
          timezone: 'Asia/Riyadh',
        }),
      });
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'branch.created',
          entityType: 'Branch',
          entityId: BRANCH_B,
          branchId: BRANCH_B,
          after: branch,
        }),
        tx,
      );
    });
  });

  describe('update', () => {
    it('applies a versioned update and audits before and after in the same transaction', async () => {
      const { service, tx, audit } = setup(member([[BRANCH_A, [PERMISSIONS.BRANCH_UPDATE]]]));
      const after = await service.update(BRANCH_A, { version: 3, name: { ar: 'محدث' } } as never);

      expect(tx.branch.updateMany).toHaveBeenCalledWith({
        where: { id: BRANCH_A, version: 3 },
        data: expect.objectContaining({
          nameAr: 'محدث',
          nameEn: null,
          version: { increment: 1 },
        }),
      });
      expect(after).toMatchObject({ version: 4 });
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'branch.updated',
          entityId: BRANCH_A,
          before: expect.objectContaining({ version: 3 }),
          after,
        }),
        tx,
      );
    });

    it('leaves names untouched when the update does not include them', async () => {
      const { service, tx } = setup();
      await service.update(BRANCH_A, { version: 3, isActive: false } as never);

      expect(tx.branch.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ nameAr: undefined, nameEn: undefined, isActive: false }),
        }),
      );
    });

    it('refuses a branch where the caller lacks branch.update', async () => {
      const { service, scoped, audit } = setup(
        member([
          [BRANCH_A, [PERMISSIONS.BRANCH_UPDATE]],
          [BRANCH_B, [PERMISSIONS.BRANCH_READ]],
        ]),
      );

      await expect(service.update(BRANCH_B, { version: 1 } as never)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(scoped.$transaction).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('reports a stale version as a conflict without auditing', async () => {
      const { service, audit } = setup({ updated: 0 });
      const error = await service.update(BRANCH_A, { version: 2 } as never).catch((e) => e);

      expect(error).toBeInstanceOf(ConflictException);
      expect((error as ConflictException).getResponse()).toMatchObject({
        code: 'VERSION_CONFLICT',
      });
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('reports a missing branch as 404 without auditing', async () => {
      const { service, audit } = setup({ existing: null, updated: 0 });

      await expect(service.update(BRANCH_B, { version: 1 } as never)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(audit.record).not.toHaveBeenCalled();
    });
  });
});
