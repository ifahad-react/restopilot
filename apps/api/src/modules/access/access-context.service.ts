import { Injectable } from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import type { Permission } from '@restopilot/shared';
import type { RequestContext } from '../../common/context/request-context.js';
import { forbidden } from '../../common/http/errors.js';
import { accessibleBranches, canAccessBranch, resolvePermissions } from './resolve-permissions.js';

/** Read-only view of the caller's tenant access, resolved by AccessGuard. */
@Injectable()
export class AccessContext {
  constructor(private readonly cls: ClsService<RequestContext>) {}

  get tenantId(): string {
    const id = this.cls.get('tenantId');
    if (!id) throw new Error('AccessContext used outside a tenant-scoped request');
    return id;
  }

  get branchId(): string | undefined {
    return this.cls.get('branchId');
  }

  get userId(): string {
    const id = this.cls.get('userId');
    if (!id) throw new Error('AccessContext used outside an authenticated request');
    return id;
  }

  get isOwner(): boolean {
    return this.cls.get('isOwner') ?? false;
  }

  /** Whether the caller holds `permission` for `branchId` (defaults to the active branch). */
  can(permission: Permission, branchId: string | null = this.branchId ?? null): boolean {
    const assignments = this.cls.get('assignments') ?? [];
    if (branchId && !canAccessBranch(assignments, this.isOwner, branchId)) return false;
    return resolvePermissions(assignments, branchId, this.isOwner).has(permission);
  }

  assert(permission: Permission, branchId?: string | null): void {
    if (!this.can(permission, branchId)) throw forbidden();
  }

  branches(): 'all' | Set<string> {
    return accessibleBranches(this.cls.get('assignments') ?? [], this.isOwner);
  }
}
