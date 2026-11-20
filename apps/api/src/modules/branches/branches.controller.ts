import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import {
  createBranchSchema,
  PERMISSIONS,
  updateBranchSchema,
  type CreateBranchInput,
  type UpdateBranchInput,
} from '@restopilot/shared';
import { ZodPipe } from '../../common/http/zod.pipe.js';
import { RequirePermissions, TenantScoped } from '../access/decorators.js';
import { Idempotent } from '../idempotency/idempotent.decorator.js';
import { BranchesService } from './branches.service.js';

@Controller('branches')
@TenantScoped()
export class BranchesController {
  constructor(private readonly branches: BranchesService) {}

  @Get()
  list() {
    return this.branches.list();
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.branches.get(id);
  }

  @Post()
  @HttpCode(201)
  @Idempotent()
  @RequirePermissions(PERMISSIONS.BRANCH_CREATE)
  create(@Body(new ZodPipe(createBranchSchema)) body: CreateBranchInput) {
    return this.branches.create(body);
  }

  /** Permission is checked against the target branch inside the service. */
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(updateBranchSchema)) body: UpdateBranchInput,
  ) {
    return this.branches.update(id, body);
  }
}
