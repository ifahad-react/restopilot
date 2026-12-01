import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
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

const { RolesService } = await import('./roles.service.js');

const TENANT = '0190a000-0000-7000-8000-000000000001';
const ROLE_ID = '0190a000-0000-7000-8000-0000000000c1';

interface RoleRow {
  id: string;
  key: string;
  isSystem: boolean;
  nameAr: string;
  nameEn: string | null;
  permissions: string[];
  version: number;
}

const customRole = (overrides: Partial<RoleRow> = {}): RoleRow => ({
  id: ROLE_ID,
  key: 'shift_lead',
  isSystem: false,
  nameAr: 'مشرف',
  nameEn: 'Shift lead',
  permissions: [PERMISSIONS.BRANCH_READ],
  version: 3,
  ...overrides,
});

interface Setup {
  /** Caller access; defaults to the tenant owner. */
  isOwner?: boolean;
  assignments?: AccessAssignment[];
  /** Row returned by `findUnique`; `null` means the role does not exist. */
  existing?: RoleRow | null;
  /** Rows touched by the versioned `updateMany`. */
  updated?: number;
}

function setup(options: Setup = {}) {
  const values: Partial<RequestContext> = {
    tenantId: TENANT,
    userId: 'caller',
    isOwner: options.isOwner ?? true,
    assignments: options.assignments ?? [],
  };
  const access = new AccessContext({ get: (key: keyof RequestContext) => values[key] } as never);

  const existing = options.existing === undefined ? customRole() : options.existing;
  const tx = {
    role: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: ROLE_ID,
        ...data,
      })),
      findUnique: vi.fn(async () => existing),
      updateMany: vi.fn(async () => ({ count: options.updated ?? 1 })),
      findUniqueOrThrow: vi.fn(async () => ({
        ...existing,
        version: (existing?.version ?? 0) + 1,
      })),
      delete: vi.fn(async () => existing),
    },
  };
  const scoped = { $transaction: vi.fn((fn: (t: typeof tx) => unknown) => fn(tx)) };
  const prisma = { scoped: vi.fn(() => scoped) };
  const audit = { record: vi.fn(async () => undefined) };
  const service = new RolesService(prisma as never, access, audit as never);
  return { service, scoped, tx, audit };
}

const delegate = (permissions: string[]): Setup => ({
  isOwner: false,
  assignments: [{ roleId: 'role-delegate', roleKey: 'custom', branchId: null, permissions }],
});

async function rejection(promise: Promise<unknown>) {
  return promise.then(
    () => {
      throw new Error('expected a rejection');
    },
    (error: unknown) => error,
  );
}

const codeOf = (error: unknown) =>
  (error as BadRequestException).getResponse() as { code?: string };

describe('RolesService', () => {
  describe('create', () => {
    it('stores de-duplicated permissions under the caller tenant and audits in the same transaction', async () => {
      const { service, tx, audit } = setup();
      const role = await service.create({
        key: 'shift_lead',
        name: { ar: 'مشرف', en: 'Shift lead' },
        permissions: [PERMISSIONS.BRANCH_READ, PERMISSIONS.BRANCH_READ, PERMISSIONS.DEVICE_READ],
      });

      expect(tx.role.create).toHaveBeenCalledWith({
        data: {
          tenantId: TENANT,
          key: 'shift_lead',
          nameAr: 'مشرف',
          nameEn: 'Shift lead',
          permissions: [PERMISSIONS.BRANCH_READ, PERMISSIONS.DEVICE_READ],
        },
      });
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'role.created', entityId: ROLE_ID, after: role }),
        tx,
      );
    });

    it('stops a delegated admin from creating a role with a permission they do not hold', async () => {
      const { service, scoped } = setup(delegate([PERMISSIONS.ROLE_MANAGE]));
      const error = await rejection(
        service.create({
          key: 'escalated',
          name: { ar: 'تصعيد' },
          permissions: [PERMISSIONS.TENANT_UPDATE],
        }),
      );
      expect(error).toBeInstanceOf(ForbiddenException);
      expect(scoped.$transaction).not.toHaveBeenCalled();
    });

    it('lets a delegated admin create a role within the permissions they hold', async () => {
      const { service, tx } = setup(delegate([PERMISSIONS.ROLE_MANAGE, PERMISSIONS.BRANCH_READ]));
      await service.create({
        key: 'viewer',
        name: { ar: 'مشاهد' },
        permissions: [PERMISSIONS.BRANCH_READ],
      });
      expect(tx.role.create).toHaveBeenCalledOnce();
    });
  });

  describe('update', () => {
    it('applies a versioned update and audits before and after', async () => {
      const before = customRole();
      const { service, tx, audit } = setup({ existing: before });
      const after = await service.update(ROLE_ID, {
        version: 3,
        name: { ar: 'مشرف وردية' },
        permissions: [PERMISSIONS.DEVICE_READ, PERMISSIONS.DEVICE_READ],
      });

      expect(tx.role.updateMany).toHaveBeenCalledWith({
        where: { id: ROLE_ID, version: 3 },
        data: {
          nameAr: 'مشرف وردية',
          nameEn: null,
          permissions: [PERMISSIONS.DEVICE_READ],
          version: { increment: 1 },
        },
      });
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'role.updated', entityId: ROLE_ID, before, after }),
        tx,
      );
    });

    it('leaves the name untouched when only permissions change', async () => {
      const { service, tx } = setup();
      await service.update(ROLE_ID, { version: 3, permissions: [PERMISSIONS.BRANCH_READ] });
      expect(tx.role.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ nameAr: undefined, nameEn: undefined }),
        }),
      );
    });

    it('returns 404 for a role outside the tenant', async () => {
      const { service, tx } = setup({ existing: null });
      const error = await rejection(service.update(ROLE_ID, { version: 0, name: { ar: 'س' } }));
      expect(error).toBeInstanceOf(NotFoundException);
      expect(tx.role.updateMany).not.toHaveBeenCalled();
    });

    it('returns 409 and writes no audit entry when the version is stale', async () => {
      const { service, audit } = setup({ updated: 0 });
      const error = await rejection(service.update(ROLE_ID, { version: 2, name: { ar: 'س' } }));
      expect(error).toBeInstanceOf(ConflictException);
      expect(codeOf(error).code).toBe('VERSION_CONFLICT');
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('locks the owner role permissions, even for the owner', async () => {
      const { service, tx } = setup({
        existing: customRole({ key: 'owner', isSystem: true, permissions: [] }),
      });
      const error = await rejection(
        service.update(ROLE_ID, { version: 3, permissions: [PERMISSIONS.BRANCH_READ] }),
      );
      expect(codeOf(error).code).toBe('SYSTEM_ROLE_LOCKED');
      expect(tx.role.updateMany).not.toHaveBeenCalled();
    });

    it('refuses to rename a system role but allows changing its permissions', async () => {
      const system = customRole({ key: 'cashier', isSystem: true });
      const renamed = setup({ existing: system });
      const error = await rejection(
        renamed.service.update(ROLE_ID, { version: 3, name: { ar: 'جديد' } }),
      );
      expect(codeOf(error).code).toBe('SYSTEM_ROLE_LOCKED');
      expect(renamed.tx.role.updateMany).not.toHaveBeenCalled();

      const regranted = setup({ existing: system });
      await regranted.service.update(ROLE_ID, {
        version: 3,
        permissions: [PERMISSIONS.DEVICE_READ],
      });
      expect(regranted.tx.role.updateMany).toHaveBeenCalledOnce();
    });

    it('stops a delegated admin from editing a role that holds more than they do', async () => {
      const { service, tx } = setup({
        ...delegate([PERMISSIONS.ROLE_MANAGE, PERMISSIONS.BRANCH_READ]),
        existing: customRole({ permissions: [PERMISSIONS.TENANT_UPDATE] }),
      });
      const error = await rejection(service.update(ROLE_ID, { version: 3, name: { ar: 'س' } }));
      expect(error).toBeInstanceOf(ForbiddenException);
      expect(tx.role.updateMany).not.toHaveBeenCalled();
    });

    it('stops a delegated admin from adding a permission they do not hold', async () => {
      const { service, scoped } = setup(
        delegate([PERMISSIONS.ROLE_MANAGE, PERMISSIONS.BRANCH_READ]),
      );
      const error = await rejection(
        service.update(ROLE_ID, { version: 3, permissions: [PERMISSIONS.TENANT_UPDATE] }),
      );
      expect(error).toBeInstanceOf(ForbiddenException);
      expect(scoped.$transaction).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('deletes a custom role and audits it in the same transaction', async () => {
      const role = customRole();
      const { service, tx, audit } = setup({ existing: role });
      await service.remove(ROLE_ID);
      expect(tx.role.delete).toHaveBeenCalledWith({ where: { id: ROLE_ID } });
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'role.deleted', entityId: ROLE_ID, before: role }),
        tx,
      );
    });

    it('returns 404 for a role outside the tenant', async () => {
      const { service, tx } = setup({ existing: null });
      const error = await rejection(service.remove(ROLE_ID));
      expect(error).toBeInstanceOf(NotFoundException);
      expect(tx.role.delete).not.toHaveBeenCalled();
    });

    it('never deletes a system role', async () => {
      const { service, tx, audit } = setup({ existing: customRole({ isSystem: true }) });
      const error = await rejection(service.remove(ROLE_ID));
      expect(codeOf(error).code).toBe('SYSTEM_ROLE_LOCKED');
      expect(tx.role.delete).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('stops a delegated admin from deleting a role that holds more than they do', async () => {
      const { service, tx } = setup({
        ...delegate([PERMISSIONS.ROLE_MANAGE]),
        existing: customRole({ permissions: [PERMISSIONS.TENANT_UPDATE] }),
      });
      const error = await rejection(service.remove(ROLE_ID));
      expect(error).toBeInstanceOf(ForbiddenException);
      expect(tx.role.delete).not.toHaveBeenCalled();
    });
  });
});
