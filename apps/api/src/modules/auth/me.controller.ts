import { Controller, Get } from '@nestjs/common';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { type AuthUser, CurrentUser } from './decorators.js';

@Controller('me')
export class MeController {
  constructor(private readonly prisma: PrismaService) {}

  /** The signed-in user and the tenants they belong to (used for the tenant switcher). */
  @Get()
  async me(@CurrentUser() user: AuthUser) {
    const memberships = await this.prisma.membership.findMany({
      where: { userId: user.id, status: 'ACTIVE' },
      include: {
        tenant: { select: { id: true, slug: true, nameAr: true, nameEn: true, status: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        locale: (user as { locale?: string }).locale ?? 'ar',
      },
      tenants: memberships.map((m) => ({ ...m.tenant, membershipId: m.id, isOwner: m.isOwner })),
    };
  }
}
