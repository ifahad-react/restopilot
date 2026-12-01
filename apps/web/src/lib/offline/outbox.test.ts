import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDbForTests } from './db';
import { enqueue, flush, listOutbox, type OutboxEntry, type SendResult } from './outbox';

const base = { method: 'POST' as const, tenantId: 't1', branchId: 'b1', deviceId: 'd1' };

beforeEach(async () => {
  await resetDbForTests();
});

describe('offline outbox', () => {
  it('persists entries in order with client-generated idempotency ids', async () => {
    const a = await enqueue({ ...base, path: '/orders', body: { n: 1 } });
    const b = await enqueue({ ...base, path: '/payments', body: { n: 2 } });
    const entries = await listOutbox();
    expect(entries.map((e) => e.id)).toEqual([a.id, b.id]);
    expect(b.seq).toBeGreaterThan(a.seq);
  });

  it('keeps every entry when writes are queued concurrently', async () => {
    const queued = await Promise.all([
      enqueue({ ...base, path: '/orders', body: { n: 1 } }),
      enqueue({ ...base, path: '/payments', body: { n: 2 } }),
      enqueue({ ...base, path: '/invoices', body: { n: 3 } }),
    ]);
    const entries = await listOutbox();
    expect(entries.map((e) => e.path)).toEqual(['/orders', '/payments', '/invoices']);
    expect(entries.map((e) => e.seq)).toEqual([1, 2, 3]);
    expect(queued.map((e) => e.seq)).toEqual([1, 2, 3]);
  });

  it('sends in order and removes delivered entries', async () => {
    await enqueue({ ...base, path: '/orders', body: {} });
    await enqueue({ ...base, path: '/payments', body: {} });
    const sent: string[] = [];
    const report = await flush(async (e) => {
      sent.push(e.path);
      return { ok: true };
    });
    expect(sent).toEqual(['/orders', '/payments']);
    expect(report).toEqual({ sent: 2, rejected: 0, remaining: 0 });
    expect(await listOutbox()).toHaveLength(0);
  });

  it('stops at a retryable failure so later writes never overtake earlier ones', async () => {
    const order = await enqueue({ ...base, path: '/orders', body: {} }, 0);
    await enqueue({ ...base, path: '/payments', body: {} }, 0);
    const sent: string[] = [];
    const offline: SendResult = {
      ok: false,
      status: 0,
      code: 'NETWORK_ERROR',
      message: 'offline',
      retryable: true,
    };
    const report = await flush(async (e) => {
      sent.push(e.path);
      return offline;
    }, 1_000);
    expect(sent).toEqual(['/orders']);
    expect(report.remaining).toBe(2);
    const [first] = await listOutbox();
    expect(first).toMatchObject({ id: order.id, attempts: 1, status: 'pending' });
    expect(first!.nextAttemptAt).toBeGreaterThan(1_000);
  });

  it('retries with the same idempotency key', async () => {
    const entry = await enqueue({ ...base, path: '/orders', body: {} }, 0);
    const keys: string[] = [];
    const send = async (e: OutboxEntry): Promise<SendResult> => {
      keys.push(e.id);
      return keys.length === 1
        ? { ok: false, status: 503, code: 'UNAVAILABLE', message: '', retryable: true }
        : { ok: true };
    };
    await flush(send, 0);
    await flush(send, Number.MAX_SAFE_INTEGER);
    expect(keys).toEqual([entry.id, entry.id]);
    expect(await listOutbox()).toHaveLength(0);
  });

  it('parks non-retryable rejections and keeps syncing the rest', async () => {
    await enqueue({ ...base, path: '/bad', body: {} });
    await enqueue({ ...base, path: '/good', body: {} });
    const report = await flush(async (e) =>
      e.path === '/bad'
        ? { ok: false, status: 400, code: 'VALIDATION_FAILED', message: 'bad', retryable: false }
        : { ok: true },
    );
    expect(report).toEqual({ sent: 1, rejected: 1, remaining: 0 });
    const [parked] = await listOutbox();
    expect(parked).toMatchObject({
      path: '/bad',
      status: 'rejected',
      lastError: { code: 'VALIDATION_FAILED' },
    });
  });
});
