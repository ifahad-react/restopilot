import { describe, expect, it } from 'vitest';
import { ApiError } from '@/lib/api';
import { toSendResult } from './sync';

describe('offline sync error classification', () => {
  it('keeps entries queued when the session has expired', () => {
    const result = toSendResult(new ApiError(401, 'UNAUTHENTICATED', 'Sign in required'));
    expect(result).toMatchObject({ ok: false, status: 401, retryable: true });
  });

  it('retries network failures, rate limits, server errors and in-flight keys', () => {
    expect(toSendResult(new ApiError(0, 'NETWORK_ERROR', 'offline'))).toMatchObject({
      retryable: true,
    });
    expect(toSendResult(new ApiError(429, 'TOO_MANY_REQUESTS', 'slow down'))).toMatchObject({
      retryable: true,
    });
    expect(toSendResult(new ApiError(503, 'UNAVAILABLE', 'down'))).toMatchObject({
      retryable: true,
    });
    expect(toSendResult(new ApiError(409, 'IDEMPOTENCY_IN_PROGRESS', 'busy'))).toMatchObject({
      retryable: true,
    });
    expect(toSendResult(new TypeError('boom'))).toMatchObject({ code: 'UNKNOWN', retryable: true });
  });

  it('parks requests the server rejected on their merits', () => {
    expect(toSendResult(new ApiError(400, 'VALIDATION_FAILED', 'bad'))).toMatchObject({
      retryable: false,
    });
    expect(toSendResult(new ApiError(403, 'FORBIDDEN', 'no'))).toMatchObject({ retryable: false });
    expect(toSendResult(new ApiError(409, 'ALREADY_EXISTS', 'dup'))).toMatchObject({
      retryable: false,
    });
  });
});
