import { ConflictException, ForbiddenException } from '@nestjs/common';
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

const { DevicesService } = await import('./devices.service.js');

const TENANT = '0190a000-0000-7000-8000-000000000001';
const BRANCH_A = '0190a000-0000-7000-8000-0000000000a1';
const BRANCH_B = '0190a000-0000-7000-8000-0000000000b1';
const DEVICE_ID = '0190a000-0000-7000-8000-0000000000d1';

const input = { id: DEVICE_ID, name: 'Front counter', type: 'POS' as const };

interface Setup {
  isOwner?: boolean;
  assignments?: AccessAssignment[];
  /** Active branch from the request; `null` means none. */
  branchId?: string | null;
  /** Whether the device id already belongs to another tenant. */
  foreign?: boolean;
  /** Branch of an existing device with this id in the caller tenant. */
  existingBranch?: string | null;
}

function setup(options: Setup = {}) {
  const values: Partial<RequestContext> = {
    tenantId: TENANT,
    userId: 'caller',
    branchId: options.branchId === null ? undefined : (options.branchId ?? BRANCH_A),
    isOwner: options.isOwner ?? true,
    assignments: options.assignments ?? [],
  };
  const access = new AccessContext({ get: (key: keyof RequestContext) => values[key] } as never);

  const row = (data: Record<string, unknown>) => ({
    isActive: true,
    lastSyncSeq: 7n,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    ...data,
  });
  const tx = {
    device: {
      findUnique: vi.fn(async () =>
        options.existingBranch ? { branchId: options.existingBranch } : null,
      ),
      upsert: vi.fn(
        async ({
          create,
          update,
        }: {
          create: Record<string, unknown>;
          update: Record<string, unknown>;
        }) =>
          options.existingBranch
            ? row({ ...create, branchId: options.existingBranch, ...update })
            : row(create),
      ),
    },
  };
  const scoped = {
    $transaction: vi.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
    device: { findMany: vi.fn(async () => [row({ id: DEVICE_ID, branchId: BRANCH_A })]) },
  };
  const prisma = {
    scoped: vi.fn(() => scoped),
    device: {
      findFirst: vi.fn(async () => (options.foreign ? { id: DEVICE_ID } : null)),
    },
  };
  const audit = { record: vi.fn(async () => undefined) };
  const service = new DevicesService(prisma as never, access, audit as never);
  return { service, prisma, scoped, tx, audit };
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

describe('DevicesService', () => {
  describe('list', () => {
    it('lists only the active branch and serialises the sync sequence as a string', async () => {
      const { service, scoped } = setup();
      const devices = await service.list();

      expect(scoped.device.findMany).toHaveBeenCalledWith({
        where: { branchId: BRANCH_A },
        orderBy: { createdAt: 'asc' },
      });
      expect(devices[0]?.lastSyncSeq).toBe('7');
    });

    it('lists every branch for a tenant-wide caller without an active branch', async () => {
      const { service, scoped } = setup({ branchId: null });
      await service.list();

      expect(scoped.device.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: {} }));
    });

    it('limits a branch-scoped caller without an active branch to their own branches', async () => {
      const { service, scoped } = setup({
        ...member([[BRANCH_B, [PERMISSIONS.DEVICE_READ]]]),
        branchId: null,
      });
      await service.list();

      expect(scoped.device.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { branchId: { in: [BRANCH_B] } } }),
      );
    });
  });

  describe('register', () => {
    it('creates a new device under the caller tenant and branch and audits in the same transaction', async () => {
      const { service, tx, audit } = setup();
      const device = await service.register(input);

      expect(tx.device.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: DEVICE_ID },
          create: expect.objectContaining({
            id: DEVICE_ID,
            tenantId: TENANT,
            branchId: BRANCH_A,
            name: 'Front counter',
            type: 'POS',
            registeredBy: 'caller',
          }),
        }),
      );
      expect(device).toMatchObject({ id: DEVICE_ID, branchId: BRANCH_A, lastSyncSeq: '7' });
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'device.registered',
          entityType: 'Device',
          entityId: DEVICE_ID,
          after: device,
        }),
        tx,
      );
    });

    it('rejects a device id that another tenant already registered', async () => {
      const { service, prisma, scoped } = setup({ foreign: true });
      const error = await service.register(input).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ConflictException);
      expect((error as ConflictException).getResponse()).toMatchObject({
        code: 'DEVICE_ID_TAKEN',
      });
      expect(prisma.device.findFirst).toHaveBeenCalledWith({
        where: { id: DEVICE_ID, NOT: { tenantId: TENANT } },
        select: { id: true },
      });
      expect(scoped.$transaction).not.toHaveBeenCalled();
    });

    it('re-registers a device in its own branch and reactivates it', async () => {
      const { service, tx } = setup({
        ...member([[BRANCH_A, [PERMISSIONS.DEVICE_MANAGE]]]),
        existingBranch: BRANCH_A,
      });
      const device = await service.register(input);

      expect(tx.device.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          update: expect.objectContaining({
            name: 'Front counter',
            branchId: BRANCH_A,
            isActive: true,
          }),
        }),
      );
      expect(device.branchId).toBe(BRANCH_A);
    });

    it('refuses to move a device out of a branch the caller cannot manage devices in', async () => {
      const { service, tx, audit } = setup({
        ...member([[BRANCH_A, [PERMISSIONS.DEVICE_MANAGE]]]),
        existingBranch: BRANCH_B,
      });

      await expect(service.register(input)).rejects.toBeInstanceOf(ForbiddenException);
      expect(tx.device.upsert).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('refuses the move when the caller can only read devices in the source branch', async () => {
      const { service, tx } = setup({
        ...member([
          [BRANCH_A, [PERMISSIONS.DEVICE_MANAGE]],
          [BRANCH_B, [PERMISSIONS.DEVICE_READ]],
        ]),
        existingBranch: BRANCH_B,
      });

      await expect(service.register(input)).rejects.toBeInstanceOf(ForbiddenException);
      expect(tx.device.upsert).not.toHaveBeenCalled();
    });

    it('moves a device into the active branch when the caller manages devices in both', async () => {
      const { service, tx } = setup({
        ...member([
          [BRANCH_A, [PERMISSIONS.DEVICE_MANAGE]],
          [BRANCH_B, [PERMISSIONS.DEVICE_MANAGE]],
        ]),
        existingBranch: BRANCH_B,
      });
      const device = await service.register(input);

      expect(tx.device.upsert).toHaveBeenCalledWith(
        expect.objectContaining({ update: expect.objectContaining({ branchId: BRANCH_A }) }),
      );
      expect(device.branchId).toBe(BRANCH_A);
    });
  });
});
