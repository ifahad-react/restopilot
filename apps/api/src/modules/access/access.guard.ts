import {
  BadRequestException,
  type CanActivate,
  type ExecutionContext,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ClsService } from 'nestjs-cls';
import { HEADERS, isUuid, type Permission } from '@restopilot/shared';
import type { AccessAssignment, RequestContext } from '../../common/context/request-context.js';
import { forbidden } from '../../common/http/errors.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import type { AuthenticatedRequest } from '../auth/auth.guard.js';
import { REQUIRED_PERMISSIONS, TENANT_SCOPE, type TenantScopeOptions } from './access.constants.js';
import { canAccessBranch, resolvePermissions } from './resolve-permissions.js';

function header(req: AuthenticatedRequest, name: string): string | undefined {
  const value = req.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Global guard (runs after AuthGuard). For tenant-scoped routes it:
 * 1. validates x-tenant-id and the caller's active membership,
 * 2. validates x-branch-id belongs to the tenant and the caller may use it,
 * 3. resolves effective permissions and enforces @RequirePermissions.
 * Unknown tenants and non-membership return the same 403, so tenant ids cannot be probed.
 */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
    private readonly cls: ClsService<RequestContext>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const targets = [context.getHandler(), context.getClass()];
    const required = this.reflector.getAllAndOverride<Permission[] | undefined>(
      REQUIRED_PERMISSIONS,
      targets,
    );
    const scope = this.reflector.getAllAndOverride<TenantScopeOptions | undefined>(
      TENANT_SCOPE,
      targets,
    );
    if (!scope && !required?.length) return true;

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const rawTenantId = header(req, HEADERS.tenant);
    const branchId = header(req, HEADERS.branch);
    const deviceId = header(req, HEADERS.device);

    if (!isUuid(rawTenantId)) {
      throw new BadRequestException({
        code: 'TENANT_REQUIRED',
        message: `Missing or invalid ${HEADERS.tenant} header`,
      });
    }
    const tenantId: string = rawTenantId;
    if (branchId !== undefined && !isUuid(branchId)) {
      throw new BadRequestException({
        code: 'INVALID_BRANCH',
        message: `Invalid ${HEADERS.branch} header`,
      });
    }
    if (scope?.branch === 'required' && !branchId) {
      throw new BadRequestException({
        code: 'BRANCH_REQUIRED',
        message: `Missing ${HEADERS.branch} header`,
      });
    }
    if (deviceId !== undefined && !isUuid(deviceId)) {
      throw new BadRequestException({
        code: 'INVALID_DEVICE',
        message: `Invalid ${HEADERS.device} header`,
      });
    }

    const membership = await this.prisma.membership.findUnique({
      where: { tenantId_userId: { tenantId, userId: req.user.id } },
      include: {
        tenant: { select: { status: true } },
        assignments: { include: { role: { select: { key: true, permissions: true } } } },
      },
    });
    if (!membership || membership.status !== 'ACTIVE')
      throw forbidden('You are not a member of this business');
    if (membership.tenant.status === 'SUSPENDED' || membership.tenant.status === 'CANCELLED') {
      throw forbidden('This business account is not active');
    }

    const assignments: AccessAssignment[] = membership.assignments.map((a) => ({
      roleId: a.roleId,
      roleKey: a.role.key,
      branchId: a.branchId,
      permissions: a.role.permissions,
    }));

    if (branchId) {
      const branch = await this.prisma.branch.findFirst({
        where: { id: branchId, tenantId },
        select: { isActive: true },
      });
      if (!branch || !canAccessBranch(assignments, membership.isOwner, branchId)) {
        throw forbidden('You do not have access to this branch');
      }
    }

    const permissions = resolvePermissions(assignments, branchId ?? null, membership.isOwner);
    for (const permission of required ?? []) {
      if (!permissions.has(permission)) throw forbidden(`Missing permission: ${permission}`);
    }

    this.cls.set('tenantId', tenantId);
    this.cls.set('branchId', branchId);
    this.cls.set('deviceId', deviceId);
    this.cls.set('membershipId', membership.id);
    this.cls.set('isOwner', membership.isOwner);
    this.cls.set('assignments', assignments);
    this.cls.set('permissions', permissions);
    return true;
  }
}
