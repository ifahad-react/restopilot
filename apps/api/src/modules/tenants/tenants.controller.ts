import { Body, Controller, Get, HttpCode, Patch, Post } from '@nestjs/common';
import {
  createTenantSchema,
  PERMISSIONS,
  updateTenantSchema,
  type CreateTenantInput,
  type UpdateTenantInput,
} from '@restopilot/shared';
import { ZodPipe } from '../../common/http/zod.pipe.js';
import { RequirePermissions, TenantScoped } from '../access/decorators.js';
import { type AuthUser, CurrentUser } from '../auth/decorators.js';
import { Idempotent } from '../idempotency/idempotent.decorator.js';
import { TenantsService } from './tenants.service.js';

@Controller('tenants')
export class TenantsController {
  constructor(private readonly tenants: TenantsService) {}

  /** Any signed-in user can create a business and becomes its owner. */
  @Post()
  @HttpCode(201)
  @Idempotent()
  create(
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(createTenantSchema)) body: CreateTenantInput,
  ) {
    return this.tenants.create(user.id, body);
  }

  @Get('current')
  @TenantScoped()
  @RequirePermissions(PERMISSIONS.TENANT_READ)
  current() {
    return this.tenants.current();
  }

  @Patch('current')
  @TenantScoped()
  @RequirePermissions(PERMISSIONS.TENANT_UPDATE)
  update(@Body(new ZodPipe(updateTenantSchema)) body: UpdateTenantInput) {
    return this.tenants.update(body);
  }
}
