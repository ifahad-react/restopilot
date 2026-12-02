vi.hoisted(() => {
  process.env.DATABASE_URL ??= 'postgresql://restopilot:restopilot@localhost:5432/restopilot';
  process.env.REDIS_URL ??= 'redis://localhost:6379';
  process.env.BETTER_AUTH_SECRET ??= 'test-secret-test-secret-test-secret-123';
  process.env.BETTER_AUTH_URL ??= 'http://localhost:4000';
  process.env.WEB_ORIGIN ??= 'http://localhost:3000';
});

const { AuditController } = await import('./audit.controller.js');

const ids = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `0190a000-0000-7000-8000-${String(900 - i).padStart(12, '0')}`,
  }));

function setup(rows: { id: string }[]) {
  const scoped = { auditLog: { findMany: vi.fn(async () => rows) } };
  const prisma = { scoped: vi.fn(() => scoped), auditLog: { findMany: vi.fn() } };
  const controller = new AuditController(prisma as never);
  return { controller, prisma, findMany: scoped.auditLog.findMany };
}

const query = (extra: Record<string, unknown> = {}) => ({ limit: 2, ...extra }) as never;

describe('AuditController.list', () => {
  it('reads only through the tenant-scoped client', async () => {
    const { controller, prisma } = setup([]);
    await controller.list(query());
    expect(prisma.scoped).toHaveBeenCalled();
    expect(prisma.auditLog.findMany).not.toHaveBeenCalled();
  });

  it('orders newest first and fetches one extra row to detect another page', async () => {
    const { controller, findMany } = setup([]);
    await controller.list(query());
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { id: 'desc' }, take: 3 }),
    );
  });

  it('returns the next cursor as the last id of a full page', async () => {
    const rows = ids(3);
    const { controller } = setup(rows);
    const result = await controller.list(query());
    expect(result.items).toEqual(rows.slice(0, 2));
    expect(result.nextCursor).toBe(rows[1]!.id);
  });

  it('returns no cursor on the last page', async () => {
    const rows = ids(2);
    const { controller } = setup(rows);
    const result = await controller.list(query());
    expect(result.items).toEqual(rows);
    expect(result.nextCursor).toBeNull();
  });

  it('pages backwards from the cursor and applies the filters', async () => {
    const { controller, findMany } = setup([]);
    const cursor = ids(1)[0]!.id;
    await controller.list(
      query({ cursor, entityType: 'Device', entityId: 'd1', actorUserId: 'user-1' }),
    );
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { entityType: 'Device', entityId: 'd1', actorUserId: 'user-1', id: { lt: cursor } },
      }),
    );
  });

  it('omits the id bound on the first page', async () => {
    const { controller, findMany } = setup([]);
    await controller.list(query());
    const [args] = findMany.mock.calls[0] as unknown as [{ where: Record<string, unknown> }];
    expect(args.where).not.toHaveProperty('id');
  });
});
