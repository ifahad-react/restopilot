import { uuidv7 } from '@restopilot/shared';
import { STORES, promisify, withStore } from './db';

/**
 * Offline outbox — the backbone of offline-first POS.
 *
 * Every write the POS makes (create order, take payment, issue invoice…) is
 * first persisted here with a client-generated id that doubles as its
 * Idempotency-Key. A sync loop replays entries in order when the network is
 * available. Because the API deduplicates by key, an entry can be resent any
 * number of times (lost response, tab crash, flaky Wi-Fi) without creating
 * duplicates. Business records carry their own client UUIDv7 ids, so the POS
 * can reference them (print receipts, link payments) before they ever sync.
 */
export interface OutboxEntry {
  /** UUIDv7 — also sent as Idempotency-Key. */
  id: string;
  /** Monotonic local order; entries sync strictly in this order. */
  seq: number;
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  body: unknown;
  tenantId: string;
  branchId: string | null;
  deviceId: string | null;
  createdAt: number;
  attempts: number;
  nextAttemptAt: number;
  status: 'pending' | 'rejected';
  lastError: { status: number; code: string; message: string } | null;
}

export type NewOutboxEntry = Pick<
  OutboxEntry,
  'method' | 'path' | 'body' | 'tenantId' | 'branchId' | 'deviceId'
> & {
  id?: string;
};

/** Result of sending one entry; `retryable` mirrors ApiError.retryable. */
export type SendResult =
  { ok: true } | { ok: false; status: number; code: string; message: string; retryable: boolean };
export type Sender = (entry: OutboxEntry) => Promise<SendResult>;

const MAX_BACKOFF_MS = 5 * 60 * 1000;

export function backoffDelay(attempts: number): number {
  const base = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** Math.max(0, attempts - 1));
  return base / 2 + Math.random() * (base / 2); // jitter avoids every terminal retrying at once
}

export async function enqueue(input: NewOutboxEntry, now = Date.now()): Promise<OutboxEntry> {
  const last = await withStore<IDBCursorWithValue | null>(STORES.outbox, 'readonly', (s) =>
    s.index('by_seq').openCursor(null, 'prev'),
  );
  const entry: OutboxEntry = {
    id: input.id ?? uuidv7(),
    seq: ((last?.value as OutboxEntry | undefined)?.seq ?? 0) + 1,
    method: input.method,
    path: input.path,
    body: input.body,
    tenantId: input.tenantId,
    branchId: input.branchId,
    deviceId: input.deviceId,
    createdAt: now,
    attempts: 0,
    nextAttemptAt: now,
    status: 'pending',
    lastError: null,
  };
  await withStore(STORES.outbox, 'readwrite', (s) => s.add(entry));
  return entry;
}

export async function listOutbox(): Promise<OutboxEntry[]> {
  return withStore(STORES.outbox, 'readonly', (s) => promisify(s.index('by_seq').getAll()));
}

export async function pendingCount(): Promise<number> {
  return (await listOutbox()).filter((e) => e.status === 'pending').length;
}

export async function removeEntry(id: string): Promise<void> {
  await withStore(STORES.outbox, 'readwrite', (s) => s.delete(id));
}

async function put(entry: OutboxEntry): Promise<void> {
  await withStore(STORES.outbox, 'readwrite', (s) => s.put(entry));
}

export interface FlushReport {
  sent: number;
  rejected: number;
  remaining: number;
}

/**
 * Sends pending entries in order. Stops at the first retryable failure so later
 * writes never overtake earlier ones (a payment must not sync before its order).
 * Non-retryable rejections (validation, permission, conflict) are parked as
 * `rejected` for a manager to review instead of blocking the queue forever.
 */
export async function flush(send: Sender, now = Date.now()): Promise<FlushReport> {
  const report: FlushReport = { sent: 0, rejected: 0, remaining: 0 };
  const entries = (await listOutbox()).filter((e) => e.status === 'pending');

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]!;
    if (entry.nextAttemptAt > now) {
      report.remaining = entries.length - i;
      break;
    }
    const result = await send(entry);
    if (result.ok) {
      await removeEntry(entry.id);
      report.sent++;
      continue;
    }
    const lastError = { status: result.status, code: result.code, message: result.message };
    if (result.retryable) {
      const attempts = entry.attempts + 1;
      await put({ ...entry, attempts, lastError, nextAttemptAt: now + backoffDelay(attempts) });
      report.remaining = entries.length - i;
      break;
    }
    await put({ ...entry, attempts: entry.attempts + 1, status: 'rejected', lastError });
    report.rejected++;
  }
  return report;
}
