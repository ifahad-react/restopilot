import { SetMetadata } from '@nestjs/common';

export const IDEMPOTENT = 'idempotency:enabled';

/**
 * Makes a mutation replay-safe. The client must send an `Idempotency-Key`
 * (UUIDv7 recommended). Repeating the same key with the same payload returns
 * the stored response instead of executing twice; a different payload is rejected.
 * Offline POS sync relies on this to retry queued writes without duplicates.
 */
export const Idempotent = () => SetMetadata(IDEMPOTENT, true);
