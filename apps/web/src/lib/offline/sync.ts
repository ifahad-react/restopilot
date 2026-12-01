'use client';

import { HEADERS } from '@restopilot/shared';
import { api, ApiError } from '@/lib/api';
import { flush, type OutboxEntry, type SendResult } from './outbox';

async function sendEntry(entry: OutboxEntry): Promise<SendResult> {
  try {
    await api(entry.path, {
      method: entry.method,
      body: entry.body,
      scoped: false, // use the tenant/branch captured when the action happened
      idempotencyKey: entry.id,
      headers: {
        [HEADERS.tenant]: entry.tenantId,
        ...(entry.branchId ? { [HEADERS.branch]: entry.branchId } : {}),
        ...(entry.deviceId ? { [HEADERS.device]: entry.deviceId } : {}),
      },
    });
    return { ok: true };
  } catch (error) {
    return toSendResult(error);
  }
}

/**
 * Decides whether a failed send stays queued or is parked for review. An
 * expired session (401) must keep the queue intact: the cashier signs in again
 * and the same entries sync, instead of every offline sale being rejected.
 */
export function toSendResult(error: unknown): SendResult {
  if (!(error instanceof ApiError)) {
    return { ok: false, status: 0, code: 'UNKNOWN', message: String(error), retryable: true };
  }
  const retryable =
    error.retryable ||
    error.status === 401 ||
    // 409 "in progress" means the server is still handling a previous send.
    error.code === 'IDEMPOTENCY_IN_PROGRESS';
  return { ok: false, status: error.status, code: error.code, message: error.message, retryable };
}

let running: Promise<unknown> | null = null;

/** Flushes the outbox once; concurrent calls share the same run. */
export function syncNow(): Promise<unknown> {
  running ??= flush(sendEntry).finally(() => {
    running = null;
  });
  return running;
}

/** Starts background sync: on reconnect, when the tab regains focus, and every 15 s. */
export function startBackgroundSync(): () => void {
  const trigger = () => {
    if (navigator.onLine) void syncNow();
  };
  window.addEventListener('online', trigger);
  document.addEventListener('visibilitychange', trigger);
  const timer = window.setInterval(trigger, 15_000);
  trigger();
  return () => {
    window.removeEventListener('online', trigger);
    document.removeEventListener('visibilitychange', trigger);
    window.clearInterval(timer);
  };
}
