import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ALL_PERMISSIONS,
  createRoleSchema,
  PERMISSIONS,
  updateRoleSchema,
  type CreateRoleInput,
  type UpdateRoleInput,
} from '@restopilot/shared';
import { ZodPipe } from '../../common/http/zod.pipe.js';
import { RequirePermissions, TenantScoped } from '../access/decorators.js';
import { Idempotent } from '../idempotency/idempotent.decorator.js';
import { RolesService } from './roles.service.js';

@Controller('roles')
@TenantScoped()
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.ROLE_READ)
  list() {
    return this.roles.list();
  }

  /** Permission catalog for the role editor. */
  @Get('permissions')
  @RequirePermissions(PERMISSIONS.ROLE_READ)
  permissions() {
    return ALL_PERMISSIONS;
  }

  @Post()
  @HttpCode(201)
  @Idempotent()
  @RequirePermissions(PERMISSIONS.ROLE_MANAGE)
  create(@Body(new ZodPipe(createRoleSchema)) body: CreateRoleInput) {
    return this.roles.create(body);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.ROLE_MANAGE)
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(updateRoleSchema)) body: UpdateRoleInput,
  ) {
    return this.roles.update(id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions(PERMISSIONS.ROLE_MANAGE)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.roles.remove(id);
  }
}
