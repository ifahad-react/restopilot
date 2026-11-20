/**
 * Permission catalog. Permissions are `<resource>.<action>` strings granted to
 * roles; a member's roles are assigned either tenant-wide or for a single branch.
 *
 * Add new permissions here as modules land (POS, inventory, KDS…). The API seeds
 * system roles from SYSTEM_ROLES and rejects unknown permission strings.
 */
export const PERMISSIONS = {
  // Tenant / SaaS administration
  TENANT_READ: 'tenant.read',
  TENANT_UPDATE: 'tenant.update',

  // Branches
  BRANCH_READ: 'branch.read',
  BRANCH_CREATE: 'branch.create',
  BRANCH_UPDATE: 'branch.update',

  // People & access
  MEMBER_READ: 'member.read',
  MEMBER_MANAGE: 'member.manage',
  ROLE_READ: 'role.read',
  ROLE_MANAGE: 'role.manage',

  // Devices (POS terminals, KDS screens) — needed for offline sync
  DEVICE_READ: 'device.read',
  DEVICE_MANAGE: 'device.manage',

  // Compliance
  AUDIT_READ: 'audit.read',
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const ALL_PERMISSIONS: readonly Permission[] = Object.freeze(Object.values(PERMISSIONS));

export function isPermission(value: unknown): value is Permission {
  return typeof value === 'string' && (ALL_PERMISSIONS as readonly string[]).includes(value);
}

/**
 * Permissions that only make sense tenant-wide. Granting them through a
 * branch-scoped assignment has no effect.
 */
export const TENANT_ONLY_PERMISSIONS: ReadonlySet<Permission> = new Set<Permission>([
  PERMISSIONS.TENANT_UPDATE,
  PERMISSIONS.BRANCH_CREATE,
  PERMISSIONS.ROLE_MANAGE,
  PERMISSIONS.MEMBER_MANAGE,
  PERMISSIONS.AUDIT_READ,
]);

export type SystemRoleKey = 'owner' | 'admin' | 'branch_manager' | 'cashier' | 'kitchen';

export interface SystemRoleDefinition {
  key: SystemRoleKey;
  name: { ar: string; en: string };
  permissions: readonly Permission[];
}

export const SYSTEM_ROLES: readonly SystemRoleDefinition[] = [
  {
    key: 'owner',
    name: { ar: 'المالك', en: 'Owner' },
    permissions: ALL_PERMISSIONS,
  },
  {
    key: 'admin',
    name: { ar: 'مدير النظام', en: 'Administrator' },
    permissions: ALL_PERMISSIONS,
  },
  {
    key: 'branch_manager',
    name: { ar: 'مدير الفرع', en: 'Branch manager' },
    permissions: [
      PERMISSIONS.TENANT_READ,
      PERMISSIONS.BRANCH_READ,
      PERMISSIONS.BRANCH_UPDATE,
      PERMISSIONS.MEMBER_READ,
      PERMISSIONS.ROLE_READ,
      PERMISSIONS.DEVICE_READ,
      PERMISSIONS.DEVICE_MANAGE,
    ],
  },
  {
    key: 'cashier',
    name: { ar: 'كاشير', en: 'Cashier' },
    permissions: [PERMISSIONS.TENANT_READ, PERMISSIONS.BRANCH_READ],
  },
  {
    key: 'kitchen',
    name: { ar: 'المطبخ', en: 'Kitchen' },
    permissions: [PERMISSIONS.TENANT_READ, PERMISSIONS.BRANCH_READ],
  },
];
