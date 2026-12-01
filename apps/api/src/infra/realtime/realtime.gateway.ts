import { Inject, Logger } from '@nestjs/common';
import { type OnGatewayConnection, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import { fromNodeHeaders } from 'better-auth/node';
import type { Server, Socket } from 'socket.io';
import { isUuid } from '@restopilot/shared';
import { env } from '../../config/env.js';
import type { Auth } from '../../modules/auth/auth.js';
import { AUTH } from '../../modules/auth/auth.constants.js';
import { canAccessBranch } from '../../modules/access/resolve-permissions.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** Same rule as AccessGuard: members of suspended or cancelled tenants get no live data. */
const INACTIVE_TENANT_STATUSES: ReadonlySet<string> = new Set(['SUSPENDED', 'CANCELLED']);

export const tenantRoom = (tenantId: string) => `tenant:${tenantId}`;
export const branchRoom = (tenantId: string, branchId: string) =>
  `tenant:${tenantId}:branch:${branchId}`;

/**
 * Socket.IO entry point for live updates (KDS tickets, order status, sync
 * notifications). Clients connect with their session cookie and
 * `auth: { tenantId, branchId? }`; they are joined to tenant/branch rooms only
 * after membership, tenant status and branch access are verified, as AccessGuard
 * does for HTTP requests.
 */
@WebSocketGateway({
  namespace: '/realtime',
  cors: { origin: env.WEB_ORIGIN, credentials: true },
})
export class RealtimeGateway implements OnGatewayConnection {
  private readonly logger = new Logger(RealtimeGateway.name);

  @WebSocketServer()
  server!: Server;

  constructor(
    @Inject(AUTH) private readonly auth: Auth,
    private readonly prisma: PrismaService,
  ) {}

  async handleConnection(client: Socket): Promise<void> {
    try {
      const session = await this.auth.api.getSession({
        headers: fromNodeHeaders(client.handshake.headers),
      });
      const handshake = (client.handshake.auth ?? {}) as { tenantId?: unknown; branchId?: unknown };
      const tenantId = isUuid(handshake.tenantId) ? handshake.tenantId : null;
      const branchId = isUuid(handshake.branchId) ? handshake.branchId : null;
      if (!session || !tenantId) return void client.disconnect(true);

      const membership = await this.prisma.membership.findUnique({
        where: { tenantId_userId: { tenantId, userId: session.user.id } },
        include: {
          tenant: { select: { status: true } },
          assignments: { select: { branchId: true } },
        },
      });
      if (!membership || membership.status !== 'ACTIVE') return void client.disconnect(true);
      if (INACTIVE_TENANT_STATUSES.has(membership.tenant.status))
        return void client.disconnect(true);

      await client.join(tenantRoom(tenantId));
      if (branchId) {
        const assignments = membership.assignments.map((a) => ({
          branchId: a.branchId,
          roleId: '',
          roleKey: '',
          permissions: [],
        }));
        const branch = await this.prisma.branch.findFirst({
          where: { id: branchId, tenantId },
          select: { id: true },
        });
        if (!branch || !canAccessBranch(assignments, membership.isOwner, branchId))
          return void client.disconnect(true);
        await client.join(branchRoom(tenantId, branchId));
      }
      client.data = { userId: session.user.id, tenantId, branchId };
    } catch (error) {
      this.logger.warn(`Realtime connection rejected: ${(error as Error).message}`);
      client.disconnect(true);
    }
  }

  emitToTenant(tenantId: string, event: string, payload: unknown): void {
    this.server.to(tenantRoom(tenantId)).emit(event, payload);
  }

  emitToBranch(tenantId: string, branchId: string, event: string, payload: unknown): void {
    this.server.to(branchRoom(tenantId, branchId)).emit(event, payload);
  }
}
