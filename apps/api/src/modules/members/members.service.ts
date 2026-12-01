import { BadRequestException, Injectable } from '@nestjs/common';
import type { AddMemberInput, SetMemberAssignmentsInput } from '@restopilot/shared';
import { notFound } from '../../common/http/errors.js';
import { PrismaService, type TenantTx } from '../../infra/prisma/prisma.service.js';
import { AccessContext } from '../access/access-context.service.js';
import { AuditService } from '../audit/audit.service.js';

type Assignment = SetMemberAssignmentsInput['assignments'][number];

@Injectable()
export class MembersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessContext,
    private readonly audit: AuditService,
  ) {}

  list() {
    return this.prisma.scoped().membership.findMany({
      include: {
        user: { select: { id: true, name: true, email: true } },
        assignments: { select: { id: true, roleId: true, branchId: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  /** Adds an existing user to the tenant. (Email invitations come with the notifications module.) */
  async add(input: AddMemberInput) {
    const user = await this.prisma.user.findUnique({
      where: { email: input.email },
      select: { id: true },
    });
    if (!user) throw notFound('User');
    return this.prisma.scoped().$transaction(async (tx) => {
      await this.validateAssignments(tx, input.assignments);
      const membership = await tx.membership.create({
        data: { tenantId: this.access.tenantId, userId: user.id },
      });
      await this.writeAssignments(tx, membership.id, input.assignments);
      await this.audit.record(
        {
          action: 'member.added',
          entityType: 'Membership',
          entityId: membership.id,
          after: { userId: user.id, assignments: input.assignments },
        },
        tx,
      );
      return membership;
    });
  }

  async setAssignments(membershipId: string, input: SetMemberAssignmentsInput) {
    return this.prisma.scoped().$transaction(async (tx) => {
      const membership = await tx.membership.findUnique({
        where: { id: membershipId },
        include: {
          assignments: {
            select: { roleId: true, branchId: true, role: { select: { permissions: true } } },
          },
        },
      });
      if (!membership) throw notFound('Member');
      if (membership.isOwner) {
        throw new BadRequestException({
          code: 'OWNER_LOCKED',
          message: "The owner's access cannot be changed",
        });
      }
      // Changing a member's access also revokes what they hold, so the caller
      // must hold all of it; otherwise a delegated admin could demote a superior.
      this.access.assertCanGrant(membership.assignments.flatMap((a) => a.role.permissions));
      await this.validateAssignments(tx, input.assignments);
      await tx.roleAssignment.deleteMany({ where: { membershipId } });
      await this.writeAssignments(tx, membershipId, input.assignments);
      await this.audit.record(
        {
          action: 'member.assignments_changed',
          entityType: 'Membership',
          entityId: membershipId,
          before: membership.assignments.map(({ roleId, branchId }) => ({ roleId, branchId })),
          after: input.assignments,
        },
        tx,
      );
      return tx.membership.findUniqueOrThrow({
        where: { id: membershipId },
        include: { assignments: { select: { id: true, roleId: true, branchId: true } } },
      });
    });
  }

  private async validateAssignments(tx: TenantTx, assignments: Assignment[]) {
    const roleIds = [...new Set(assignments.map((a) => a.roleId))];
    const branchIds = [
      ...new Set(assignments.map((a) => a.branchId).filter((b): b is string => !!b)),
    ];
    const [roles, branches] = await Promise.all([
      tx.role.findMany({
        where: { id: { in: roleIds } },
        select: { id: true, key: true, permissions: true },
      }),
      tx.branch.count({ where: { id: { in: branchIds } } }),
    ]);
    if (roles.length !== roleIds.length || branches !== branchIds.length) {
      throw new BadRequestException({
        code: 'INVALID_ASSIGNMENT',
        message: 'Unknown role or branch',
      });
    }
    if (roles.some((r) => r.key === 'owner')) {
      throw new BadRequestException({
        code: 'OWNER_LOCKED',
        message: 'The owner role cannot be assigned',
      });
    }
    this.access.assertCanGrant(roles.flatMap((r) => r.permissions));
  }

  private async writeAssignments(tx: TenantTx, membershipId: string, assignments: Assignment[]) {
    const unique = new Map(assignments.map((a) => [`${a.roleId}:${a.branchId ?? '*'}`, a]));
    await tx.roleAssignment.createMany({
      data: [...unique.values()].map((a) => ({
        tenantId: this.access.tenantId,
        membershipId,
        roleId: a.roleId,
        branchId: a.branchId ?? null,
      })),
    });
  }
}
