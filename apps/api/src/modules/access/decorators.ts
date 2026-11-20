import { applyDecorators, SetMetadata } from '@nestjs/common';
import type { Permission } from '@restopilot/shared';
import { REQUIRED_PERMISSIONS, TENANT_SCOPE, type TenantScopeOptions } from './access.constants.js';

/**
 * Marks a controller or route as tenant-scoped: the caller must send x-tenant-id
 * for a tenant they are an active member of. Optionally requires x-branch-id.
 */
export const TenantScoped = (options: TenantScopeOptions = { branch: 'optional' }) =>
  SetMetadata(TENANT_SCOPE, options);

/** Requires every listed permission for the active tenant/branch. Implies @TenantScoped(). */
export const RequirePermissions = (...permissions: Permission[]) =>
  applyDecorators(SetMetadata(REQUIRED_PERMISSIONS, permissions));
