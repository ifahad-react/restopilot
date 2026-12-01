import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { firstValueFrom, of, throwError } from 'rxjs';

vi.hoisted(() => {
  process.env.DATABASE_URL ??= 'postgresql://restopilot:restopilot@localhost:5432/restopilot';
  process.env.REDIS_URL ??= 'redis://localhost:6379';
  process.env.BETTER_AUTH_SECRET ??= 'test-secret-test-secret-test-secret-123';
  process.env.BETTER_AUTH_URL ??= 'http://localhost:4000';
  process.env.WEB_ORIGIN ??= 'http://localhost:3000';
});

const { IdempotencyInterceptor } = await import('./idempotency.interceptor.js');
const { requestHash } = await import('./request-hash.js');
const { Prisma } = await import('../../generated/prisma/client.js');

const TENANT = '0190a000-0000-7000-8000-000000000001';
const USER = 'user-1';
const KEY = '0190a000-0000-7000-8000-0000000000aa';
const PATH = '/api/v1/branches';
const BODY = { code: 'NORTH', name: { ar: 'فرع الشمال' } };

const uniqueViolation = () =>
  new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: 'test',
  });

interface Existing {
  requestHash?: string;
  status?: 'IN_PROGRESS' | 'COMPLETED';
  createdAt?: Date;
  responseCode?: number | null;
  responseBody?: unknown;
}

function setup(
  options: {
    key?: string | undefined;
    tenantId?: string;
    existing?: Existing;
    enabled?: boolean;
  } = {},
) {
  const existing = options.existing
    ? {
        id: 'record-existing',
        requestHash: requestHash('POST', PATH, BODY),
        status: 'IN_PROGRESS' as const,
        createdAt: new Date(),
        responseCode: null,
        responseBody: null,
        ...options.existing,
      }
    : null;
  const prisma = {
    idempotencyRecord: {
      create: existing
        ? vi.fn().mockRejectedValueOnce(uniqueViolation()).mockResolvedValue({ id: 'record-new' })
        : vi.fn().mockResolvedValue({ id: 'record-new' }),
      findUnique: vi.fn().mockResolvedValue(existing),
      update: vi.fn().mockResolvedValue({}),
      delete: vi.fn().mockResolvedValue({}),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  };
  const reflector = { getAllAndOverride: vi.fn().mockReturnValue(options.enabled ?? true) };
  const context = { tenantId: 'tenantId' in options ? options.tenantId : TENANT, userId: USER };
  const cls = { get: vi.fn((name: keyof typeof context) => context[name]) };
  const interceptor = new IdempotencyInterceptor(reflector as never, prisma as never, cls as never);

  const headers: Record<string, string> = {};
  if (options.key !== undefined || !('key' in options))
    headers['idempotency-key'] = options.key ?? KEY;
  const req = { method: 'POST', originalUrl: `${PATH}?x=1`, path: PATH, headers, body: BODY };
  const res = { statusCode: 201, status: vi.fn(), setHeader: vi.fn() };
  const execution = {
    getType: () => 'http',
    getHandler: () => () => undefined,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
  } as unknown as ExecutionContext;

  return { interceptor, prisma, execution, res };
}

const handlerReturning = (value: unknown): CallHandler => ({
  handle: vi.fn(() => of(value)),
});

describe('IdempotencyInterceptor', () => {
  it('passes through routes that are not marked @Idempotent()', async () => {
    const { interceptor, prisma, execution } = setup({ enabled: false, key: undefined });
    const next = handlerReturning({ ok: true });
    await expect(firstValueFrom(interceptor.intercept(execution, next))).resolves.toEqual({
      ok: true,
    });
    expect(prisma.idempotencyRecord.create).not.toHaveBeenCalled();
  });

  it.each([undefined, 'short', 'has spaces in it'])(
    'rejects a missing or malformed key (%s)',
    (key) => {
      const { interceptor, execution } = setup({ key });
      const next = handlerReturning({});
      expect(() => interceptor.intercept(execution, next)).toThrow(
        expect.objectContaining({ status: 400 }),
      );
      expect(next.handle).not.toHaveBeenCalled();
    },
  );

  it('claims the key under the tenant, runs the handler once and stores its response', async () => {
    const { interceptor, prisma, execution } = setup();
    const next = handlerReturning({ id: 'branch-1' });

    await expect(firstValueFrom(interceptor.intercept(execution, next))).resolves.toEqual({
      id: 'branch-1',
    });

    expect(next.handle).toHaveBeenCalledTimes(1);
    expect(prisma.idempotencyRecord.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          scope: TENANT,
          key: KEY,
          tenantId: TENANT,
          userId: USER,
          path: PATH,
          requestHash: requestHash('POST', PATH, BODY),
        }),
      }),
    );
    expect(prisma.idempotencyRecord.update).toHaveBeenCalledWith({
      where: { id: 'record-new' },
      data: expect.objectContaining({
        status: 'COMPLETED',
        responseCode: 201,
        responseBody: { id: 'branch-1' },
      }),
    });
  });

  it('scopes keys to the user on routes without a tenant', async () => {
    const { interceptor, prisma, execution } = setup({ tenantId: undefined });
    await firstValueFrom(interceptor.intercept(execution, handlerReturning({})));
    expect(prisma.idempotencyRecord.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ scope: `user:${USER}`, tenantId: null }),
      }),
    );
  });

  it('replays a completed request without running the handler again', async () => {
    const { interceptor, execution, res } = setup({
      existing: { status: 'COMPLETED', responseCode: 201, responseBody: { id: 'branch-1' } },
    });
    const next = handlerReturning({ id: 'branch-2' });

    await expect(firstValueFrom(interceptor.intercept(execution, next))).resolves.toEqual({
      id: 'branch-1',
    });
    expect(next.handle).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.setHeader).toHaveBeenCalledWith('Idempotent-Replayed', 'true');
  });

  it('rejects a key reused with a different request', async () => {
    const { interceptor, execution } = setup({
      existing: { status: 'COMPLETED', requestHash: 'other-request' },
    });
    const next = handlerReturning({});

    await expect(firstValueFrom(interceptor.intercept(execution, next))).rejects.toMatchObject({
      status: 422,
      response: expect.objectContaining({ code: 'IDEMPOTENCY_KEY_REUSED' }),
    });
    expect(next.handle).not.toHaveBeenCalled();
  });

  it('rejects a concurrent request while the first one is still in progress', async () => {
    const { interceptor, prisma, execution } = setup({
      existing: { status: 'IN_PROGRESS', createdAt: new Date() },
    });
    const next = handlerReturning({});

    await expect(firstValueFrom(interceptor.intercept(execution, next))).rejects.toMatchObject({
      status: 409,
      response: expect.objectContaining({ code: 'IDEMPOTENCY_IN_PROGRESS' }),
    });
    expect(next.handle).not.toHaveBeenCalled();
    expect(prisma.idempotencyRecord.deleteMany).not.toHaveBeenCalled();
  });

  it('takes over a stale in-progress lock left by a request that died', async () => {
    const { interceptor, prisma, execution } = setup({
      existing: { status: 'IN_PROGRESS', createdAt: new Date(Date.now() - 3 * 60 * 1000) },
    });
    const next = handlerReturning({ id: 'branch-1' });

    await expect(firstValueFrom(interceptor.intercept(execution, next))).resolves.toEqual({
      id: 'branch-1',
    });
    expect(prisma.idempotencyRecord.deleteMany).toHaveBeenCalledWith({
      where: { id: 'record-existing', status: 'IN_PROGRESS' },
    });
    expect(prisma.idempotencyRecord.create).toHaveBeenCalledTimes(2);
    expect(next.handle).toHaveBeenCalledTimes(1);
  });

  it('releases the key when the handler fails so the client can retry', async () => {
    const { interceptor, prisma, execution } = setup();
    const failure = new Error('boom');
    const next: CallHandler = { handle: vi.fn(() => throwError(() => failure)) };

    await expect(firstValueFrom(interceptor.intercept(execution, next))).rejects.toBe(failure);
    expect(prisma.idempotencyRecord.delete).toHaveBeenCalledWith({ where: { id: 'record-new' } });
    expect(prisma.idempotencyRecord.update).not.toHaveBeenCalled();
  });

  it('keeps the key and returns the committed response when storing it fails', async () => {
    const { interceptor, prisma, execution } = setup();
    prisma.idempotencyRecord.update.mockRejectedValueOnce(new Error('connection lost'));
    const next = handlerReturning({ id: 'branch-1' });

    await expect(firstValueFrom(interceptor.intercept(execution, next))).resolves.toEqual({
      id: 'branch-1',
    });
    expect(next.handle).toHaveBeenCalledTimes(1);
    expect(prisma.idempotencyRecord.delete).not.toHaveBeenCalled();
  });
});
