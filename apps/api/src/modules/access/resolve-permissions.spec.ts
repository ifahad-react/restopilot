import { ALL_PERMISSIONS, PERMISSIONS } from '@restopilot/shared';
import type { AccessAssignment } from '../../common/context/request-context.js';
import { accessibleBranches, canAccessBranch, resolvePermissions } from './resolve-permissions.js';

const BRANCH_A = '0190a000-0000-7000-8000-00000000000a';
const BRANCH_B = '0190a000-0000-7000-8000-00000000000b';

const role = (branchId: string | null, permissions: string[]): AccessAssignment => ({
  roleId: 'r',
  roleKey: 'k',
  branchId,
  permissions,
});

describe('resolvePermissions', () => {
  it('grants owners every permission', () => {
    expect(resolvePermissions([], BRANCH_A, true).size).toBe(ALL_PERMISSIONS.length);
  });

  it('applies tenant-wide roles to every branch', () => {
    const perms = resolvePermissions([role(null, [PERMISSIONS.BRANCH_UPDATE])], BRANCH_B, false);
    expect(perms.has(PERMISSIONS.BRANCH_UPDATE)).toBe(true);
  });

  it('applies branch roles only to their branch', () => {
    const assignments = [role(BRANCH_A, [PERMISSIONS.BRANCH_UPDATE])];
    expect(resolvePermissions(assignments, BRANCH_A, false).has(PERMISSIONS.BRANCH_UPDATE)).toBe(
      true,
    );
    expect(resolvePermissions(assignments, BRANCH_B, false).has(PERMISSIONS.BRANCH_UPDATE)).toBe(
      false,
    );
    expect(resolvePermissions(assignments, null, false).has(PERMISSIONS.BRANCH_UPDATE)).toBe(false);
  });

  it('never lets a branch role grant tenant-only permissions', () => {
    const perms = resolvePermissions(
      [role(BRANCH_A, [PERMISSIONS.ROLE_MANAGE, PERMISSIONS.BRANCH_READ])],
      BRANCH_A,
      false,
    );
    expect(perms.has(PERMISSIONS.ROLE_MANAGE)).toBe(false);
    expect(perms.has(PERMISSIONS.BRANCH_READ)).toBe(true);
  });

  it('ignores unknown permission strings stored on a role', () => {
    expect(resolvePermissions([role(null, ['pos.everything'])], null, false).size).toBe(0);
  });
});

describe('branch access', () => {
  it('limits branch-only members to their branches', () => {
    const assignments = [role(BRANCH_A, [])];
    expect(accessibleBranches(assignments, false)).toEqual(new Set([BRANCH_A]));
    expect(canAccessBranch(assignments, false, BRANCH_B)).toBe(false);
  });

  it('gives tenant-wide members and owners every branch', () => {
    expect(accessibleBranches([role(null, [])], false)).toBe('all');
    expect(accessibleBranches([], true)).toBe('all');
  });
});
