import { Global, Module } from '@nestjs/common';
import { AccessContext } from './access-context.service.js';

@Global()
@Module({
  providers: [AccessContext],
  exports: [AccessContext],
})
export class AccessModule {}
