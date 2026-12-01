import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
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

const { MembersService } = await import('./members.service.js');

const TENANT = '0190a000-0000-7000-8000-000000000001';
const BRANCH_A = '0190a000-0000-7000-8000-00000000000a';
const BRANCH_B = '0190a000-0000-7000-8000-00000000000b';
const ROLE_CASHIER = '0190a000-0000-7000-8000-0000000000c1';
const ROLE_KITCHEN = '0190a000-0000-7000-8000-0000000000c2';
const ROLE_OWNER = '0190a000-0000-7000-8000-0000000000c0';
const MEMBERSHIP = '0190a000-0000-7000-8000-0000000000e1';
const NEW_USER = 'user-new';

interface RoleRow {
  id: string;
  key: string;
  permissions: string[];
}

const ROLES: RoleRow[] = [
  { id: ROLE_CASHIER, key: 'cashier', permissions: [PERMISSIONS.BRANCH_READ] },
  { id: ROLE_KITCHEN, key: 'kitchen', permissions: [PERMISSIONS.DEVICE_READ] },
  { id: ROLE_OWNER, key: 'owner', permissions: [PERMISSIONS.TENANT_UPDATE] },
];
const BRANCHES = [BRANCH_A, BRANCH_B];

interface Target {
  isOwner: boolean;
  assignments: { roleId: string; branchId: string | null; role: { permissions: string[] } }[];
}

interface Setup {
  /** Caller access; defaults to the tenant owner. */
  isOwner?: boolean;
  assignments?: AccessAssignment[];
  user?: { id: string } | null;
  target?: Target | null;
}

function setup(options: Setup = {}) {
  const values: Partial<RequestContext> = {
    tenantId: TENANT,
    userId: 'caller',
    isOwner: options.isOwner ?? true,
    assignments: options.assignments ?? [],
  };
  const access = new AccessContext({ get: (key: keyof RequestContext) => values[key] } as never);

  const tx = {
    role: {
      findMany: vi.fn(async ({ where }: { where: { id: { in: string[] } } }) =>
        ROLES.filter((r) => where.id.in.includes(r.id)),
      ),
    },
    branch: {
      count: vi.fn(
        async ({ where }: { where: { id: { in: string[] } } }) =>
          BRANCHES.filter((b) => where.id.in.includes(b)).length,
      ),
    },
    membership: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: MEMBERSHIP,
        ...data,
      })),
      findUnique: vi.fn(async () => (options.target === undefined ? null : options.target)),
      findUniqueOrThrow: vi.fn(async () => ({ id: MEMBERSHIP, assignments: [] })),
    },
    roleAssignment: {
      createMany: vi.fn(async () => ({ count: 1 })),
      deleteMany: vi.fn(async () => ({ count: 1 })),
    },
  };
  const scoped = { $transaction: vi.fn((fn: (t: typeof tx) => unknown) => fn(tx)) };
  const prisma = {
    user: {
      findUnique: vi.fn(async () => (options.user === undefined ? { id: NEW_USER } : options.user)),
    },
    scoped: vi.fn(() => scoped),
  };
  const audit = { record: vi.fn(async () => undefined) };
  const service = new MembersService(prisma as never, access, audit as never);
  return { service, prisma, scoped, tx, audit };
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

describe('MembersService', () => {
  describe('add', () => {
    it('rejects an unknown email before opening a transaction', async () => {
      const { service, scoped } = setup({ user: null });
      const error = await rejection(
        service.add({ email: 'nobody@example.com', assignments: [{ roleId: ROLE_CASHIER }] }),
      );
      expect(error).toBeInstanceOf(NotFoundException);
      expect(scoped.$transaction).not.toHaveBeenCalled();
    });

    it('creates the membership, writes de-duplicated assignments and audits in the same transaction', async () => {
      const { service, tx, audit } = setup();
      const assignments = [
        { roleId: ROLE_CASHIER, branchId: BRANCH_A },
        { roleId: ROLE_CASHIER, branchId: BRANCH_A },
        { roleId: ROLE_KITCHEN },
      ];

      const membership = await service.add({ email: 'new@example.com', assignments });

      expect(membership.id).toBe(MEMBERSHIP);
      expect(tx.membership.create).toHaveBeenCalledWith({
        data: { tenantId: TENANT, userId: NEW_USER },
      });
      expect(tx.roleAssignment.createMany).toHaveBeenCalledWith({
        data: [
          { tenantId: TENANT, membershipId: MEMBERSHIP, roleId: ROLE_CASHIER, branchId: BRANCH_A },
          { tenantId: TENANT, membershipId: MEMBERSHIP, roleId: ROLE_KITCHEN, branchId: null },
        ],
      });
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'member.added',
          entityType: 'Membership',
          entityId: MEMBERSHIP,
          after: { userId: NEW_USER, assignments },
        }),
        tx,
      );
    });

    it('accepts several roles in the same branch', async () => {
      const { service, tx } = setup();
      await service.add({
        email: 'new@example.com',
        assignments: [
          { roleId: ROLE_CASHIER, branchId: BRANCH_A },
          { roleId: ROLE_KITCHEN, branchId: BRANCH_A },
        ],
      });
      expect(tx.branch.count).toHaveBeenCalledWith({ where: { id: { in: [BRANCH_A] } } });
      expect(tx.roleAssignment.createMany).toHaveBeenCalledOnce();
    });

    it.each([
      ['an unknown role', { roleId: '0190a000-0000-7000-8000-0000000000ff' }],
      [
        'an unknown branch',
        { roleId: ROLE_CASHIER, branchId: '0190a000-0000-7000-8000-0000000000bf' },
      ],
    ])('rejects %s without writing anything', async (_label, assignment) => {
      const { service, tx, audit } = setup();
      const error = await rejection(
        service.add({ email: 'new@example.com', assignments: [assignment] }),
      );
      expect(error).toBeInstanceOf(BadRequestException);
      expect((error as BadRequestException).getResponse()).toMatchObject({
        code: 'INVALID_ASSIGNMENT',
      });
      expect(tx.membership.create).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('never assigns the owner role, even when the owner asks', async () => {
      const { service, tx } = setup();
      const error = await rejection(
        service.add({ email: 'new@example.com', assignments: [{ roleId: ROLE_OWNER }] }),
      );
      expect((error as BadRequestException).getResponse()).toMatchObject({
        code: 'OWNER_LOCKED',
      });
      expect(tx.membership.create).not.toHaveBeenCalled();
    });

    it('stops a delegated admin from granting a permission they do not hold', async () => {
      const { service, tx } = setup(delegate([PERMISSIONS.MEMBER_MANAGE, PERMISSIONS.BRANCH_READ]));
      const error = await rejection(
        service.add({ email: 'new@example.com', assignments: [{ roleId: ROLE_KITCHEN }] }),
      );
      expect(error).toBeInstanceOf(ForbiddenException);
      expect(tx.membership.create).not.toHaveBeenCalled();

      const ok = setup(delegate([PERMISSIONS.MEMBER_MANAGE, PERMISSIONS.BRANCH_READ]));
      await ok.service.add({ email: 'new@example.com', assignments: [{ roleId: ROLE_CASHIER }] });
      expect(ok.tx.membership.create).toHaveBeenCalledOnce();
    });
  });

  describe('setAssignments', () => {
    const current: Target = {
      isOwner: false,
      assignments: [
        {
          roleId: ROLE_CASHIER,
          branchId: BRANCH_A,
          role: { permissions: [PERMISSIONS.BRANCH_READ] },
        },
      ],
    };

    it('returns 404 for a member outside the tenant', async () => {
      const { service, tx } = setup({ target: null });
      const error = await rejection(
        service.setAssignments(MEMBERSHIP, { assignments: [{ roleId: ROLE_KITCHEN }] }),
      );
      expect(error).toBeInstanceOf(NotFoundException);
      expect(tx.roleAssignment.deleteMany).not.toHaveBeenCalled();
    });

    it("never changes the owner's access", async () => {
      const { service, tx } = setup({ target: { ...current, isOwner: true } });
      const error = await rejection(
        service.setAssignments(MEMBERSHIP, { assignments: [{ roleId: ROLE_KITCHEN }] }),
      );
      expect((error as BadRequestException).getResponse()).toMatchObject({
        code: 'OWNER_LOCKED',
      });
      expect(tx.roleAssignment.deleteMany).not.toHaveBeenCalled();
    });

    it('stops a delegated admin from revoking access they do not hold', async () => {
      const { service, tx } = setup({
        ...delegate([PERMISSIONS.MEMBER_MANAGE, PERMISSIONS.DEVICE_READ]),
        target: current,
      });
      const error = await rejection(
        service.setAssignments(MEMBERSHIP, { assignments: [{ roleId: ROLE_KITCHEN }] }),
      );
      expect(error).toBeInstanceOf(ForbiddenException);
      expect(tx.roleAssignment.deleteMany).not.toHaveBeenCalled();
    });

    it('rejects an invalid replacement before removing the current assignments', async () => {
      const { service, tx } = setup({ target: current });
      await rejection(
        service.setAssignments(MEMBERSHIP, { assignments: [{ roleId: ROLE_OWNER }] }),
      );
      expect(tx.roleAssignment.deleteMany).not.toHaveBeenCalled();
      expect(tx.roleAssignment.createMany).not.toHaveBeenCalled();
    });

    it('replaces the assignments and audits before and after in the same transaction', async () => {
      const { service, tx, audit } = setup({ target: current });
      const next = [{ roleId: ROLE_KITCHEN, branchId: BRANCH_B }];

      await service.setAssignments(MEMBERSHIP, { assignments: next });

      expect(tx.roleAssignment.deleteMany).toHaveBeenCalledWith({
        where: { membershipId: MEMBERSHIP },
      });
      expect(tx.roleAssignment.createMany).toHaveBeenCalledWith({
        data: [
          { tenantId: TENANT, membershipId: MEMBERSHIP, roleId: ROLE_KITCHEN, branchId: BRANCH_B },
        ],
      });
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'member.assignments_changed',
          entityId: MEMBERSHIP,
          before: [{ roleId: ROLE_CASHIER, branchId: BRANCH_A }],
          after: next,
        }),
        tx,
      );
    });
  });
});
