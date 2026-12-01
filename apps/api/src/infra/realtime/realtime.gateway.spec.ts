import type { Socket } from 'socket.io';

vi.hoisted(() => {
  process.env.DATABASE_URL ??= 'postgresql://restopilot:restopilot@localhost:5432/restopilot';
  process.env.REDIS_URL ??= 'redis://localhost:6379';
  process.env.BETTER_AUTH_SECRET ??= 'test-secret-test-secret-test-secret-123';
  process.env.BETTER_AUTH_URL ??= 'http://localhost:4000';
  process.env.WEB_ORIGIN ??= 'http://localhost:3000';
});

const { RealtimeGateway, branchRoom, tenantRoom } = await import('./realtime.gateway.js');

const TENANT = '0190a000-0000-7000-8000-000000000001';
const BRANCH = '0190a000-0000-7000-8000-00000000000a';
const USER = 'user-1';

type TenantStatus = 'TRIAL' | 'ACTIVE' | 'SUSPENDED' | 'CANCELLED';

function setup(options: { tenantStatus?: TenantStatus; branchInTenant?: boolean } = {}) {
  const auth = { api: { getSession: vi.fn().mockResolvedValue({ user: { id: USER } }) } };
  const prisma = {
    membership: {
      findUnique: vi.fn().mockResolvedValue({
        status: 'ACTIVE',
        isOwner: true,
        tenant: { status: options.tenantStatus ?? 'ACTIVE' },
        assignments: [{ branchId: null }],
      }),
    },
    branch: {
      findFirst: vi
        .fn()
        .mockResolvedValue(options.branchInTenant === false ? null : { id: BRANCH }),
    },
  };
  const gateway = new RealtimeGateway(auth as never, prisma as never);
  return { gateway, prisma };
}

function socket(auth: Record<string, unknown>) {
  const joined: string[] = [];
  const client = {
    handshake: { headers: {}, auth },
    join: vi.fn((room: string) => {
      joined.push(room);
      return Promise.resolve();
    }),
    disconnect: vi.fn(),
    data: undefined as unknown,
  };
  return { client: client as unknown as Socket & typeof client, joined };
}

describe('RealtimeGateway.handleConnection', () => {
  it('joins tenant and branch rooms for an active member', async () => {
    const { gateway } = setup();
    const { client, joined } = socket({ tenantId: TENANT, branchId: BRANCH });
    await gateway.handleConnection(client);
    expect(client.disconnect).not.toHaveBeenCalled();
    expect(joined).toEqual([tenantRoom(TENANT), branchRoom(TENANT, BRANCH)]);
  });

  it.each<TenantStatus>(['SUSPENDED', 'CANCELLED'])(
    'rejects members of a %s tenant before joining any room',
    async (tenantStatus) => {
      const { gateway } = setup({ tenantStatus });
      const { client, joined } = socket({ tenantId: TENANT });
      await gateway.handleConnection(client);
      expect(client.disconnect).toHaveBeenCalledWith(true);
      expect(joined).toEqual([]);
    },
  );

  it('rejects a branch that does not belong to the tenant', async () => {
    const { gateway, prisma } = setup({ branchInTenant: false });
    const { client, joined } = socket({ tenantId: TENANT, branchId: BRANCH });
    await gateway.handleConnection(client);
    expect(prisma.branch.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: BRANCH, tenantId: TENANT } }),
    );
    expect(client.disconnect).toHaveBeenCalledWith(true);
    expect(joined).not.toContain(branchRoom(TENANT, BRANCH));
  });
});
