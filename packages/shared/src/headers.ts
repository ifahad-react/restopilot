/**
 * HTTP headers that carry request scope between clients (web, POS, KDS) and the API.
 * Header names are lowercase because Node normalises incoming header names.
 */
export const HEADERS = {
  /** Active tenant (business). Required on every tenant-scoped endpoint. */
  tenant: 'x-tenant-id',
  /** Active branch. Required on branch-scoped endpoints, optional elsewhere. */
  branch: 'x-branch-id',
  /** Registered device (POS terminal / KDS screen) that produced the request. */
  device: 'x-device-id',
  /** Client-generated key that makes a mutation safe to retry (offline sync). */
  idempotencyKey: 'idempotency-key',
  /** Correlation id echoed back in responses and logs. */
  requestId: 'x-request-id',
} as const;
