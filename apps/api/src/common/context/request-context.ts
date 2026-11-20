import type { ClsStore } from 'nestjs-cls';
import type { Permission } from '@restopilot/shared';

export interface AccessAssignment {
  roleId: string;
  roleKey: string;
  branchId: string | null;
  permissions: string[];
}

/** Values resolved once per request and readable anywhere through ClsService. */
export interface RequestContext extends ClsStore {
  requestId: string;
  ip?: string;
  userAgent?: string;
  userId?: string;
  tenantId?: string;
  branchId?: string;
  deviceId?: string;
  membershipId?: string;
  isOwner?: boolean;
  assignments?: AccessAssignment[];
  /** Effective permissions for the active branch (or tenant-wide when no branch). */
  permissions?: ReadonlySet<Permission>;
}
