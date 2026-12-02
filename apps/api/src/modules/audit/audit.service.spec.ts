import type { RequestContext } from '../../common/context/request-context.js';

vi.hoisted(() => {
  process.env.DATABASE_URL ??= 'postgresql://restopilot:restopilot@localhost:5432/restopilot';
  process.env.REDIS_URL ??= 'redis://localhost:6379';
  process.env.BETTER_AUTH_SECRET ??= 'test-secret-test-secret-test-secret-123';
  process.env.BETTER_AUTH_URL ??= 'http://localhost:4000';
  process.env.WEB_ORIGIN ??= 'http://localhost:3000';
});

const { AuditService } = await import('./audit.service.js');

const TENANT = '0190a000-0000-7000-8000-000000000001';
const OTHER_TENANT = '0190a000-0000-7000-8000-000000000002';
const BRANCH = '0190a000-0000-7000-8000-0000000000a1';
const OTHER_BRANCH = '0190a000-0000-7000-8000-0000000000b1';

function setup(context: Partial<RequestContext> = {}, requestId: string | null = 'req-1') {
  const values: Partial<RequestContext> = {
    tenantId: TENANT,
    branchId: BRANCH,
    userId: 'user-1',
    deviceId: 'device-1',
    ip: '203.0.113.7',
    userAgent: 'pos/1.0',
    ...context,
  };
  const cls = {
    get: vi.fn((key: keyof RequestContext) => values[key]),
    getId: vi.fn(() => requestId ?? undefined),
  };
  const prisma = { auditLog: { create: vi.fn(async () => ({})) } };
  const service = new AuditService(prisma as never, cls as never);
  return { service, prisma };
}

const base = { action: 'device.registered', entityType: 'Device' };

describe('AuditService.record', () => {
  it('fills tenant, branch, actor, device and request details from the request context', async () => {
    const { service, prisma } = setup();
    await service.record({ ...base, entityId: 'd1' });
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: {
        tenantId: TENANT,
        branchId: BRANCH,
        actorUserId: 'user-1',
        deviceId: 'device-1',
        action: 'device.registered',
        entityType: 'Device',
        entityId: 'd1',
        before: undefined,
        after: undefined,
        metadata: undefined,
        ipAddress: '203.0.113.7',
        userAgent: 'pos/1.0',
        requestId: 'req-1',
      },
    });
  });

  it('stores null for context values that are missing', async () => {
    const { service, prisma } = setup(
      {
        branchId: undefined,
        userId: undefined,
        deviceId: undefined,
        ip: undefined,
        userAgent: undefined,
      },
      null,
    );
    await service.record(base);
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        branchId: null,
        actorUserId: null,
        deviceId: null,
        entityId: null,
        ipAddress: null,
        userAgent: null,
        requestId: null,
      }),
    });
  });

  it('lets an explicit tenant override the request tenant', async () => {
    const { service, prisma } = setup();
    await service.record({ ...base, tenantId: OTHER_TENANT });
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ tenantId: OTHER_TENANT }),
    });
  });

  it('works outside a tenant-scoped request when the tenant is given', async () => {
    const { service, prisma } = setup({ tenantId: undefined });
    await service.record({ ...base, tenantId: OTHER_TENANT });
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ tenantId: OTHER_TENANT }),
    });
  });

  it('refuses to write an entry without any tenant', async () => {
    const { service, prisma } = setup({ tenantId: undefined });
    await expect(service.record(base)).rejects.toThrow('Audit entry requires a tenant');
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });

  it('uses an explicit branch, including an explicit null, over the request branch', async () => {
    const { service, prisma } = setup();
    await service.record({ ...base, branchId: OTHER_BRANCH });
    await service.record({ ...base, branchId: null });
    expect(prisma.auditLog.create).toHaveBeenNthCalledWith(1, {
      data: expect.objectContaining({ branchId: OTHER_BRANCH }),
    });
    expect(prisma.auditLog.create).toHaveBeenNthCalledWith(2, {
      data: expect.objectContaining({ branchId: null }),
    });
  });

  it('serializes before, after and metadata to plain JSON', async () => {
    const { service, prisma } = setup();
    const when = new Date('2026-12-02T00:00:00.000Z');
    await service.record({
      ...base,
      before: { name: 'Old', skipped: undefined },
      after: { name: 'New', at: when },
      metadata: { reason: 'move' },
    });
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        before: { name: 'Old' },
        after: { name: 'New', at: '2026-12-02T00:00:00.000Z' },
        metadata: { reason: 'move' },
      }),
    });
  });

  it('writes through the given transaction client instead of the root client', async () => {
    const { service, prisma } = setup();
    const tx = { auditLog: { create: vi.fn(async () => ({})) } };
    await service.record(base, tx);
    expect(tx.auditLog.create).toHaveBeenCalledTimes(1);
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });

  it('propagates a failed write so the surrounding transaction rolls back', async () => {
    const { service } = setup();
    const tx = { auditLog: { create: vi.fn(async () => Promise.reject(new Error('db down'))) } };
    await expect(service.record(base, tx)).rejects.toThrow('db down');
  });
});
