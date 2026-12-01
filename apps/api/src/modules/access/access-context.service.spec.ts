import { ForbiddenException } from '@nestjs/common';
import { PERMISSIONS } from '@restopilot/shared';
import type { AccessAssignment, RequestContext } from '../../common/context/request-context.js';
import { AccessContext } from './access-context.service.js';

const TENANT = '0190a000-0000-7000-8000-000000000001';
const BRANCH_A = '0190a000-0000-7000-8000-00000000000a';
const BRANCH_B = '0190a000-0000-7000-8000-00000000000b';

const assignment = (branchId: string | null, permissions: string[]): AccessAssignment => ({
  roleId: `role-${branchId ?? 'all'}`,
  roleKey: 'custom',
  branchId,
  permissions,
});

function context(store: Partial<RequestContext> = {}) {
  const values: Partial<RequestContext> = { tenantId: TENANT, userId: 'user-1', ...store };
  const cls = { get: vi.fn((key: keyof RequestContext) => values[key]) };
  return new AccessContext(cls as never);
}

describe('AccessContext', () => {
  describe('request identity', () => {
    it('exposes the tenant, user and branch resolved by the guard', () => {
      const access = context({ branchId: BRANCH_A });
      expect(access.tenantId).toBe(TENANT);
      expect(access.userId).toBe('user-1');
      expect(access.branchId).toBe(BRANCH_A);
      expect(access.isOwner).toBe(false);
    });

    it('throws when used outside a tenant-scoped or authenticated request', () => {
      const access = context({ tenantId: undefined, userId: undefined });
      expect(() => access.tenantId).toThrow(/outside a tenant-scoped request/);
      expect(() => access.userId).toThrow(/outside an authenticated request/);
    });
  });

  describe('can / assert', () => {
    it('grants branch permissions only in the assigned branch', () => {
      const access = context({
        assignments: [assignment(BRANCH_A, [PERMISSIONS.DEVICE_MANAGE])],
      });
      expect(access.can(PERMISSIONS.DEVICE_MANAGE, BRANCH_A)).toBe(true);
      expect(access.can(PERMISSIONS.DEVICE_MANAGE, BRANCH_B)).toBe(false);
      expect(access.can(PERMISSIONS.DEVICE_MANAGE, null)).toBe(false);
    });

    it('defaults to the active branch', () => {
      const assignments = [assignment(BRANCH_A, [PERMISSIONS.BRANCH_UPDATE])];
      expect(context({ branchId: BRANCH_A, assignments }).can(PERMISSIONS.BRANCH_UPDATE)).toBe(
        true,
      );
      expect(context({ branchId: BRANCH_B, assignments }).can(PERMISSIONS.BRANCH_UPDATE)).toBe(
        false,
      );
    });

    it('applies tenant-wide assignments to every branch', () => {
      const access = context({ assignments: [assignment(null, [PERMISSIONS.BRANCH_READ])] });
      expect(access.can(PERMISSIONS.BRANCH_READ, BRANCH_A)).toBe(true);
      expect(access.can(PERMISSIONS.BRANCH_READ, BRANCH_B)).toBe(true);
      expect(access.can(PERMISSIONS.BRANCH_READ, null)).toBe(true);
    });

    it('never grants tenant-only permissions through a branch assignment', () => {
      const access = context({
        assignments: [assignment(BRANCH_A, [PERMISSIONS.MEMBER_MANAGE, PERMISSIONS.AUDIT_READ])],
      });
      expect(access.can(PERMISSIONS.MEMBER_MANAGE, BRANCH_A)).toBe(false);
      expect(access.can(PERMISSIONS.AUDIT_READ, BRANCH_A)).toBe(false);
    });

    it('lets owners do anything anywhere', () => {
      const access = context({ isOwner: true, assignments: [] });
      expect(access.can(PERMISSIONS.ROLE_MANAGE, BRANCH_B)).toBe(true);
      expect(access.can(PERMISSIONS.DEVICE_MANAGE, null)).toBe(true);
    });

    it('denies everything when the request has no assignments', () => {
      const access = context();
      expect(access.can(PERMISSIONS.BRANCH_READ, BRANCH_A)).toBe(false);
      expect(access.can(PERMISSIONS.BRANCH_READ, null)).toBe(false);
    });

    it('assert throws a 403 when the permission is missing', () => {
      const access = context({ assignments: [assignment(BRANCH_A, [PERMISSIONS.DEVICE_READ])] });
      expect(() => access.assert(PERMISSIONS.DEVICE_READ, BRANCH_A)).not.toThrow();
      expect(() => access.assert(PERMISSIONS.DEVICE_READ, BRANCH_B)).toThrow(ForbiddenException);
    });
  });

  describe('assertCanGrant', () => {
    it('allows granting permissions held tenant-wide', () => {
      const access = context({
        assignments: [
          assignment(null, [PERMISSIONS.MEMBER_MANAGE, PERMISSIONS.BRANCH_READ]),
          assignment(null, [PERMISSIONS.DEVICE_READ]),
        ],
      });
      expect(() =>
        access.assertCanGrant([PERMISSIONS.BRANCH_READ, PERMISSIONS.DEVICE_READ]),
      ).not.toThrow();
      expect(() => access.assertCanGrant([])).not.toThrow();
    });

    it('rejects granting a permission the caller does not hold', () => {
      const access = context({
        assignments: [assignment(null, [PERMISSIONS.MEMBER_MANAGE, PERMISSIONS.BRANCH_READ])],
      });
      expect(() =>
        access.assertCanGrant([PERMISSIONS.BRANCH_READ, PERMISSIONS.ROLE_MANAGE]),
      ).toThrow(ForbiddenException);
      expect(() => access.assertCanGrant([PERMISSIONS.ROLE_MANAGE])).toThrow(
        /Cannot grant a permission you do not hold: role\.manage/,
      );
    });

    it('does not count permissions held only in a branch', () => {
      const access = context({
        branchId: BRANCH_A,
        assignments: [
          assignment(null, [PERMISSIONS.MEMBER_MANAGE]),
          assignment(BRANCH_A, [PERMISSIONS.DEVICE_MANAGE]),
        ],
      });
      expect(() => access.assertCanGrant([PERMISSIONS.DEVICE_MANAGE])).toThrow(ForbiddenException);
    });

    it('rejects unknown permission strings', () => {
      const access = context({ assignments: [assignment(null, ['not.a.permission'])] });
      expect(() => access.assertCanGrant(['not.a.permission'])).toThrow(ForbiddenException);
    });

    it('lets owners grant anything', () => {
      const access = context({ isOwner: true, assignments: [] });
      expect(() =>
        access.assertCanGrant([PERMISSIONS.ROLE_MANAGE, PERMISSIONS.TENANT_UPDATE]),
      ).not.toThrow();
    });
  });

  describe('branches', () => {
    it('returns only the assigned branches for branch-scoped members', () => {
      const access = context({
        assignments: [
          assignment(BRANCH_A, [PERMISSIONS.BRANCH_READ]),
          assignment(BRANCH_B, [PERMISSIONS.DEVICE_READ]),
        ],
      });
      expect(access.branches()).toEqual(new Set([BRANCH_A, BRANCH_B]));
    });

    it('returns all for owners and tenant-wide members', () => {
      expect(context({ isOwner: true }).branches()).toBe('all');
      expect(
        context({ assignments: [assignment(null, [PERMISSIONS.BRANCH_READ])] }).branches(),
      ).toBe('all');
    });

    it('returns an empty set without assignments', () => {
      expect(context().branches()).toEqual(new Set());
    });
  });
});
