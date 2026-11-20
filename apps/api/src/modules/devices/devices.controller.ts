import { Body, Controller, Get, Post } from '@nestjs/common';
import { PERMISSIONS, registerDeviceSchema, type RegisterDeviceInput } from '@restopilot/shared';
import { ZodPipe } from '../../common/http/zod.pipe.js';
import { RequirePermissions, TenantScoped } from '../access/decorators.js';
import { Idempotent } from '../idempotency/idempotent.decorator.js';
import { DevicesService } from './devices.service.js';

@Controller('devices')
export class DevicesController {
  constructor(private readonly devices: DevicesService) {}

  @Get()
  @TenantScoped()
  @RequirePermissions(PERMISSIONS.DEVICE_READ)
  list() {
    return this.devices.list();
  }

  @Post()
  @TenantScoped({ branch: 'required' })
  @Idempotent()
  @RequirePermissions(PERMISSIONS.DEVICE_MANAGE)
  register(@Body(new ZodPipe(registerDeviceSchema)) body: RegisterDeviceInput) {
    return this.devices.register(body);
  }
}
