import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { ClsService } from 'nestjs-cls';
import { PrismaClient } from '../../generated/prisma/client.js';
import { env } from '../../config/env.js';
import type { RequestContext } from '../../common/context/request-context.js';
import { scopeArgs } from './tenant-scope.js';

function createTenantClient(base: PrismaClient, tenantId: string) {
  return base.$extends({
    name: 'tenant-scope',
    query: {
      $allModels: {
        $allOperations({ model, operation, args, query }) {
          return query(scopeArgs(model, operation, args as never, tenantId) as never);
        },
      },
    },
  });
}

export type TenantPrismaClient = ReturnType<typeof createTenantClient>;
export type TenantTx = Parameters<Parameters<TenantPrismaClient['$transaction']>[0]>[0];

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor(private readonly cls: ClsService<RequestContext>) {
    super({ adapter: new PrismaPg({ connectionString: env.DATABASE_URL }) });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  /**
   * Client bound to the active request's tenant. Use it for every query on
   * tenant-owned data. Throws when called outside a tenant-scoped request.
   */
  scoped(): TenantPrismaClient {
    const tenantId = this.cls.get('tenantId');
    if (!tenantId)
      throw new Error('No tenant in request context; mark the route with @TenantScoped()');
    return this.forTenant(tenantId);
  }

  /** Client bound to an explicit tenant (background jobs, onboarding). */
  forTenant(tenantId: string): TenantPrismaClient {
    return createTenantClient(this, tenantId);
  }
}
