import { notFound, versionConflict } from '../http/errors.js';

/**
 * Applies an optimistic-concurrency update: `updateMany({ where: { id, version } })`
 * must touch exactly one row, otherwise the row is missing (404) or stale (409).
 */
export async function assertVersionedUpdate(
  entity: string,
  result: { count: number },
  exists: () => Promise<unknown>,
): Promise<void> {
  if (result.count === 1) return;
  if (await exists()) throw versionConflict(entity);
  throw notFound(entity);
}
