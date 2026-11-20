import { isValidIdempotencyKey, requestHash, stableStringify } from './request-hash.js';

describe('idempotency request hashing', () => {
  it('ignores object key order', () => {
    expect(stableStringify({ b: 1, a: { d: 2, c: [3, { f: 1, e: 2 }] } })).toBe(
      stableStringify({ a: { c: [3, { e: 2, f: 1 }], d: 2 }, b: 1 }),
    );
  });

  it('distinguishes different payloads, paths and methods', () => {
    const base = requestHash('POST', '/api/v1/branches', { code: 'B1' });
    expect(requestHash('POST', '/api/v1/branches', { code: 'B2' })).not.toBe(base);
    expect(requestHash('POST', '/api/v1/roles', { code: 'B1' })).not.toBe(base);
    expect(requestHash('PUT', '/api/v1/branches', { code: 'B1' })).not.toBe(base);
    expect(requestHash('post', '/api/v1/branches', { code: 'B1' })).toBe(base);
  });

  it('accepts UUIDs and rejects junk keys', () => {
    expect(isValidIdempotencyKey('0190a000-0000-7000-8000-00000000000a')).toBe(true);
    expect(isValidIdempotencyKey('short')).toBe(false);
    expect(isValidIdempotencyKey('has spaces in it')).toBe(false);
  });
});
