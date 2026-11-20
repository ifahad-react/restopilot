import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import {
  addMemberSchema,
  PERMISSIONS,
  setMemberAssignmentsSchema,
  type AddMemberInput,
  type SetMemberAssignmentsInput,
} from '@restopilot/shared';
import { ZodPipe } from '../../common/http/zod.pipe.js';
import { RequirePermissions, TenantScoped } from '../access/decorators.js';
import { Idempotent } from '../idempotency/idempotent.decorator.js';
import { MembersService } from './members.service.js';

@Controller('members')
@TenantScoped()
export class MembersController {
  constructor(private readonly members: MembersService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.MEMBER_READ)
  list() {
    return this.members.list();
  }

  @Post()
  @HttpCode(201)
  @Idempotent()
  @RequirePermissions(PERMISSIONS.MEMBER_MANAGE)
  add(@Body(new ZodPipe(addMemberSchema)) body: AddMemberInput) {
    return this.members.add(body);
  }

  @Put(':id/assignments')
  @RequirePermissions(PERMISSIONS.MEMBER_MANAGE)
  setAssignments(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(setMemberAssignmentsSchema)) body: SetMemberAssignmentsInput,
  ) {
    return this.members.setAssignments(id, body);
  }
}
