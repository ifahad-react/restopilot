/**
 * Tenant isolation for Prisma. `withTenantScope(client, tenantId)` returns a
 * client whose queries on tenant-owned models are always filtered by, and
 * written with, the given tenant id. A missing `where` clause therefore can
 * never read or modify another tenant's rows.
 *
 * Nested writes are not rewritten: services must write tenant-owned children
 * through their own delegate (e.g. `tx.branch.create`), not via nested `create`.
 */
export const TENANT_SCOPED_MODELS: ReadonlySet<string> = new Set([
  'Branch',
  'Membership',
  'Role',
  'RoleAssignment',
  'Device',
  'AuditLog',
]);

const WHERE_OPERATIONS = new Set([
  'findUnique',
  'findUniqueOrThrow',
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
  'update',
  'updateMany',
  'updateManyAndReturn',
  'delete',
  'deleteMany',
]);

type Args = Record<string, unknown> & {
  where?: Record<string, unknown>;
  data?: unknown;
  create?: Record<string, unknown>;
};

/** Pure argument rewrite — exported for unit tests. */
export function scopeArgs(
  model: string,
  operation: string,
  args: Args | undefined,
  tenantId: string,
): Args {
  const next: Args = { ...args };
  if (!TENANT_SCOPED_MODELS.has(model)) return next;

  if (WHERE_OPERATIONS.has(operation)) {
    next.where = { ...next.where, tenantId };
  }
  if (operation === 'create') {
    next.data = { ...(next.data as Record<string, unknown>), tenantId };
  }
  if (operation === 'createMany' || operation === 'createManyAndReturn') {
    const rows = Array.isArray(next.data) ? next.data : [next.data];
    next.data = rows.map((row) => ({ ...(row as Record<string, unknown>), tenantId }));
  }
  if (operation === 'upsert') {
    next.where = { ...next.where, tenantId };
    next.create = { ...next.create, tenantId };
  }
  return next;
}
