/**
 * UUIDv7 (RFC 9562) generator usable in browsers, service workers and Node.
 *
 * Every record that can be created on a device while offline (orders, payments,
 * invoices…) gets its primary key from the client. UUIDv7 is time-ordered, so
 * keys stay index-friendly in PostgreSQL, and globally unique, so records made
 * on different terminals never collide when they sync.
 */
const HEX: string[] = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));

let lastTimestamp = -1;
let sequence = 0;

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
}

export function uuidv7(now: number = Date.now()): string {
  const bytes = randomBytes(16);

  // Keep ids monotonic within the same millisecond using a 12-bit counter in rand_a.
  if (now === lastTimestamp) {
    sequence = (sequence + 1) & 0xfff;
    if (sequence === 0) now = lastTimestamp + 1;
  } else {
    sequence = (((bytes[6] ?? 0) & 0x0f) << 8) | (bytes[7] ?? 0);
    sequence &= 0x7ff; // leave head-room for increments
  }
  lastTimestamp = now;

  const ts = BigInt(now);
  bytes[0] = Number((ts >> 40n) & 0xffn);
  bytes[1] = Number((ts >> 32n) & 0xffn);
  bytes[2] = Number((ts >> 24n) & 0xffn);
  bytes[3] = Number((ts >> 16n) & 0xffn);
  bytes[4] = Number((ts >> 8n) & 0xffn);
  bytes[5] = Number(ts & 0xffn);
  bytes[6] = 0x70 | ((sequence >> 8) & 0x0f); // version 7
  bytes[7] = sequence & 0xff;
  bytes[8] = 0x80 | ((bytes[8] ?? 0) & 0x3f); // RFC 4122 variant

  let out = '';
  for (let i = 0; i < 16; i++) {
    out += HEX[bytes[i] ?? 0];
    if (i === 3 || i === 5 || i === 7 || i === 9) out += '-';
  }
  return out;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

/** Milliseconds since epoch encoded in a UUIDv7. */
export function uuidv7Timestamp(id: string): number {
  return parseInt(id.replace(/-/g, '').slice(0, 12), 16);
}
