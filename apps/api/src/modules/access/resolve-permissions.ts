import {
  ALL_PERMISSIONS,
  TENANT_ONLY_PERMISSIONS,
  isPermission,
  type Permission,
} from '@restopilot/shared';
import type { AccessAssignment } from '../../common/context/request-context.js';

/**
 * Effective permissions of a member for a request.
 *
 * - Owners have every permission everywhere.
 * - Tenant-wide assignments (branchId = null) apply to every branch.
 * - Branch assignments apply only when the request targets that branch, and
 *   never grant tenant-only permissions (creating branches, managing roles…).
 */
export function resolvePermissions(
  assignments: readonly AccessAssignment[],
  branchId: string | null,
  isOwner: boolean,
): Set<Permission> {
  if (isOwner) return new Set(ALL_PERMISSIONS);

  const granted = new Set<Permission>();
  for (const assignment of assignments) {
    const tenantWide = assignment.branchId === null;
    if (!tenantWide && assignment.branchId !== branchId) continue;
    for (const permission of assignment.permissions) {
      if (!isPermission(permission)) continue;
      if (!tenantWide && TENANT_ONLY_PERMISSIONS.has(permission)) continue;
      granted.add(permission);
    }
  }
  return granted;
}

/** Branch ids the member can operate in; `'all'` when they hold any tenant-wide role. */
export function accessibleBranches(
  assignments: readonly AccessAssignment[],
  isOwner: boolean,
): 'all' | Set<string> {
  if (isOwner || assignments.some((a) => a.branchId === null)) return 'all';
  return new Set(assignments.map((a) => a.branchId).filter((id): id is string => id !== null));
}

export function canAccessBranch(
  assignments: readonly AccessAssignment[],
  isOwner: boolean,
  branchId: string,
): boolean {
  const branches = accessibleBranches(assignments, isOwner);
  return branches === 'all' || branches.has(branchId);
}
