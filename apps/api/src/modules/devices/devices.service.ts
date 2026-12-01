import { ConflictException, Injectable } from '@nestjs/common';
import { PERMISSIONS, type RegisterDeviceInput } from '@restopilot/shared';
import type { Device } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AccessContext } from '../access/access-context.service.js';
import { AuditService } from '../audit/audit.service.js';

const toDto = (d: Device) => ({ ...d, lastSyncSeq: d.lastSyncSeq.toString() });

@Injectable()
export class DevicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessContext,
    private readonly audit: AuditService,
  ) {}

  async list() {
    const branchId = this.access.branchId;
    const allowed = this.access.branches();
    const devices = await this.prisma.scoped().device.findMany({
      where: branchId ? { branchId } : allowed === 'all' ? {} : { branchId: { in: [...allowed] } },
      orderBy: { createdAt: 'asc' },
    });
    return devices.map(toDto);
  }

  /**
   * Registers (or re-registers) a device under the active branch. The id is
   * generated on the device, so re-running registration after a reinstall or a
   * lost response is safe. An id owned by another tenant is rejected, and a
   * device can only be moved out of a branch the caller may manage devices in.
   */
  async register(input: RegisterDeviceInput) {
    const tenantId = this.access.tenantId;
    const branchId = this.access.branchId!;
    const foreign = await this.prisma.device.findFirst({
      where: { id: input.id, NOT: { tenantId } },
      select: { id: true },
    });
    if (foreign)
      throw new ConflictException({
        code: 'DEVICE_ID_TAKEN',
        message: 'Device id already registered',
      });

    return this.prisma.scoped().$transaction(async (tx) => {
      const existing = await tx.device.findUnique({
        where: { id: input.id },
        select: { branchId: true },
      });
      if (existing && existing.branchId !== branchId) {
        this.access.assert(PERMISSIONS.DEVICE_MANAGE, existing.branchId);
      }
      const device = await tx.device.upsert({
        where: { id: input.id },
        create: {
          id: input.id,
          tenantId,
          branchId,
          name: input.name,
          type: input.type,
          registeredBy: this.access.userId,
          lastSeenAt: new Date(),
        },
        update: { name: input.name, branchId, isActive: true, lastSeenAt: new Date() },
      });
      await this.audit.record(
        {
          action: 'device.registered',
          entityType: 'Device',
          entityId: device.id,
          after: toDto(device),
        },
        tx,
      );
      return toDto(device);
    });
  }
}
