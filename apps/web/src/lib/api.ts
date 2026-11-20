import { HEADERS, uuidv7, type ApiErrorBody } from '@restopilot/shared';
import { useWorkspace } from '@/stores/workspace';
import { publicEnv } from './env';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
    readonly requestId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** Network failures and 5xx/429 are worth retrying; 4xx are not. */
  get retryable(): boolean {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }
}

export interface ApiRequest {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Send x-tenant-id / x-branch-id from the active workspace. Default true. */
  scoped?: boolean;
  /** Explicit idempotency key (e.g. from the offline outbox). Mutations get a fresh one otherwise. */
  idempotencyKey?: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export async function api<T>(path: string, req: ApiRequest = {}): Promise<T> {
  const method = req.method ?? 'GET';
  const headers: Record<string, string> = { accept: 'application/json', ...req.headers };
  if (req.body !== undefined) headers['content-type'] = 'application/json';

  if (req.scoped !== false) {
    const { tenantId, branchId } = useWorkspace.getState();
    if (tenantId) headers[HEADERS.tenant] = tenantId;
    if (branchId) headers[HEADERS.branch] = branchId;
  }
  if (method !== 'GET') headers[HEADERS.idempotencyKey] = req.idempotencyKey ?? uuidv7();

  let res: Response;
  try {
    res = await fetch(`${publicEnv.apiUrl}/api/v1${path}`, {
      method,
      headers,
      body: req.body === undefined ? undefined : JSON.stringify(req.body),
      credentials: 'include',
      signal: req.signal,
    });
  } catch (error) {
    throw new ApiError(0, 'NETWORK_ERROR', (error as Error).message);
  }

  if (res.status === 204) return undefined as T;
  const payload: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (payload as ApiErrorBody | null)?.error;
    throw new ApiError(
      res.status,
      err?.code ?? 'HTTP_ERROR',
      err?.message ?? res.statusText,
      err?.details,
      err?.requestId,
    );
  }
  return payload as T;
}
