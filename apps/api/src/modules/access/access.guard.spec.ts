import { BadRequestException, ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { HEADERS, PERMISSIONS, type Permission } from '@restopilot/shared';

vi.hoisted(() => {
  process.env.DATABASE_URL ??= 'postgresql://restopilot:restopilot@localhost:5432/restopilot';
  process.env.REDIS_URL ??= 'redis://localhost:6379';
  process.env.BETTER_AUTH_SECRET ??= 'test-secret-test-secret-test-secret-123';
  process.env.BETTER_AUTH_URL ??= 'http://localhost:4000';
  process.env.WEB_ORIGIN ??= 'http://localhost:3000';
});

const { AccessGuard } = await import('./access.guard.js');
const { REQUIRED_PERMISSIONS, TENANT_SCOPE } = await import('./access.constants.js');

const TENANT = '0190a000-0000-7000-8000-000000000001';
const BRANCH_A = '0190a000-0000-7000-8000-00000000000a';
const BRANCH_B = '0190a000-0000-7000-8000-00000000000b';
const DEVICE = '0190a000-0000-7000-8000-0000000000d1';
const USER = 'user-1';

type TenantStatus = 'TRIAL' | 'ACTIVE' | 'SUSPENDED' | 'CANCELLED';

interface Assignment {
  roleId: string;
  branchId: string | null;
  role: { key: string; permissions: string[] };
}

interface Setup {
  scope?: { branch: 'required' | 'optional' };
  required?: Permission[];
  membership?: {
    status?: 'ACTIVE' | 'SUSPENDED';
    isOwner?: boolean;
    tenantStatus?: TenantStatus;
    assignments?: Assignment[];
  } | null;
  /** Whether the requested branch exists in the tenant. */
  branchInTenant?: boolean;
  headers?: Record<string, string | string[] | undefined>;
}

const cashierAt = (branchId: string | null): Assignment => ({
  roleId: `role-${branchId ?? 'all'}`,
  branchId,
  role: { key: 'cashier', permissions: [PERMISSIONS.BRANCH_READ, PERMISSIONS.DEVICE_READ] },
});

function setup(options: Setup = {}) {
  const metadata: Record<string, unknown> = {
    [TENANT_SCOPE]: 'scope' in options ? options.scope : { branch: 'optional' },
    [REQUIRED_PERMISSIONS]: options.required,
  };
  const reflector = { getAllAndOverride: vi.fn((key: string) => metadata[key]) };
  const membership =
    options.membership === null
      ? null
      : {
          id: 'membership-1',
          status: options.membership?.status ?? 'ACTIVE',
          isOwner: options.membership?.isOwner ?? false,
          tenant: { status: options.membership?.tenantStatus ?? 'ACTIVE' },
          assignments: options.membership?.assignments ?? [cashierAt(null)],
        };
  const prisma = {
    membership: { findUnique: vi.fn().mockResolvedValue(membership) },
    branch: {
      findFirst: vi
        .fn()
        .mockResolvedValue(options.branchInTenant === false ? null : { isActive: true }),
    },
  };
  const store = new Map<string, unknown>();
  const cls = { set: vi.fn((key: string, value: unknown) => store.set(key, value)) };
  const guard = new AccessGuard(reflector as never, prisma as never, cls as never);

  const req = { user: { id: USER }, headers: { [HEADERS.tenant]: TENANT, ...options.headers } };
  const context = {
    getType: () => 'http',
    getHandler: () => () => undefined,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;

  return { guard, context, prisma, store };
}

describe('AccessGuard', () => {
  it('lets routes without tenant scope or permissions through untouched', async () => {
    const { guard, context, prisma } = setup({ scope: undefined, required: undefined });
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(prisma.membership.findUnique).not.toHaveBeenCalled();
  });

  it('requires a valid tenant header', async () => {
    const missing = setup({ headers: { [HEADERS.tenant]: undefined } });
    await expect(missing.guard.canActivate(missing.context)).rejects.toMatchObject({
      response: { code: 'TENANT_REQUIRED' },
    });
    const invalid = setup({ headers: { [HEADERS.tenant]: 'not-a-uuid' } });
    await expect(invalid.guard.canActivate(invalid.context)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(invalid.prisma.membership.findUnique).not.toHaveBeenCalled();
  });

  it('rejects malformed branch and device headers', async () => {
    const branch = setup({ headers: { [HEADERS.branch]: 'nope' } });
    await expect(branch.guard.canActivate(branch.context)).rejects.toMatchObject({
      response: { code: 'INVALID_BRANCH' },
    });
    const device = setup({ headers: { [HEADERS.device]: 'nope' } });
    await expect(device.guard.canActivate(device.context)).rejects.toMatchObject({
      response: { code: 'INVALID_DEVICE' },
    });
  });

  it('requires a branch header on branch-required routes', async () => {
    const { guard, context } = setup({ scope: { branch: 'required' } });
    await expect(guard.canActivate(context)).rejects.toMatchObject({
      response: { code: 'BRANCH_REQUIRED' },
    });
  });

  it('returns the same 403 for unknown tenants and suspended memberships', async () => {
    const stranger = setup({ membership: null });
    await expect(stranger.guard.canActivate(stranger.context)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    const suspended = setup({ membership: { status: 'SUSPENDED' } });
    await expect(suspended.guard.canActivate(suspended.context)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(stranger.prisma.membership.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tenantId_userId: { tenantId: TENANT, userId: USER } } }),
    );
  });

  it.each<TenantStatus>(['SUSPENDED', 'CANCELLED'])('rejects %s tenants', async (status) => {
    const { guard, context } = setup({ membership: { isOwner: true, tenantStatus: status } });
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects a branch that belongs to another tenant, even for owners', async () => {
    const { guard, context, prisma } = setup({
      membership: { isOwner: true },
      branchInTenant: false,
      headers: { [HEADERS.branch]: BRANCH_A },
    });
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.branch.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: BRANCH_A, tenantId: TENANT } }),
    );
  });

  it('confines branch-scoped members to their own branches', async () => {
    const membership = { assignments: [cashierAt(BRANCH_A)] };
    const own = setup({
      membership,
      required: [PERMISSIONS.DEVICE_READ],
      headers: { [HEADERS.branch]: BRANCH_A },
    });
    await expect(own.guard.canActivate(own.context)).resolves.toBe(true);

    const other = setup({
      membership,
      required: [PERMISSIONS.DEVICE_READ],
      headers: { [HEADERS.branch]: BRANCH_B },
    });
    await expect(other.guard.canActivate(other.context)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('does not apply branch-scoped grants to tenant-wide requests', async () => {
    const { guard, context } = setup({
      membership: { assignments: [cashierAt(BRANCH_A)] },
      required: [PERMISSIONS.DEVICE_READ],
    });
    await expect(guard.canActivate(context)).rejects.toMatchObject({
      response: { message: `Missing permission: ${PERMISSIONS.DEVICE_READ}` },
    });
  });

  it('rejects tenant-only permissions granted through a branch role', async () => {
    const { guard, context } = setup({
      membership: {
        assignments: [
          {
            roleId: 'role-manager',
            branchId: BRANCH_A,
            role: { key: 'branch_manager', permissions: [PERMISSIONS.AUDIT_READ] },
          },
        ],
      },
      required: [PERMISSIONS.AUDIT_READ],
      headers: { [HEADERS.branch]: BRANCH_A },
    });
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('enforces every required permission', async () => {
    const { guard, context } = setup({
      required: [PERMISSIONS.BRANCH_READ, PERMISSIONS.MEMBER_MANAGE],
    });
    await expect(guard.canActivate(context)).rejects.toMatchObject({
      response: { message: `Missing permission: ${PERMISSIONS.MEMBER_MANAGE}` },
    });
  });

  it('stores the resolved access context for the request', async () => {
    const { guard, context, store } = setup({
      required: [PERMISSIONS.DEVICE_READ],
      headers: { [HEADERS.branch]: BRANCH_A, [HEADERS.device]: DEVICE },
    });
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(store.get('tenantId')).toBe(TENANT);
    expect(store.get('branchId')).toBe(BRANCH_A);
    expect(store.get('deviceId')).toBe(DEVICE);
    expect(store.get('membershipId')).toBe('membership-1');
    expect(store.get('isOwner')).toBe(false);
    expect(store.get('assignments')).toEqual([
      {
        roleId: 'role-all',
        roleKey: 'cashier',
        branchId: null,
        permissions: [PERMISSIONS.BRANCH_READ, PERMISSIONS.DEVICE_READ],
      },
    ]);
    expect([...(store.get('permissions') as Set<string>)].sort()).toEqual(
      [PERMISSIONS.BRANCH_READ, PERMISSIONS.DEVICE_READ].sort(),
    );
  });

  it('uses the first value when a header is sent more than once', async () => {
    const { guard, context, store } = setup({
      headers: { [HEADERS.tenant]: [TENANT, '0190a000-0000-7000-8000-000000000002'] },
    });
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(store.get('tenantId')).toBe(TENANT);
  });
});
