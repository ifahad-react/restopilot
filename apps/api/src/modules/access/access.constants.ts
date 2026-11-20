export const TENANT_SCOPE = 'access:tenantScope';
export const REQUIRED_PERMISSIONS = 'access:permissions';

export interface TenantScopeOptions {
  /** Whether the request must name a branch via the x-branch-id header. */
  branch: 'required' | 'optional';
}
