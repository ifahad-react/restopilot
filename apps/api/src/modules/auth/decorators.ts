import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { AuthSession } from './auth.js';
import { IS_PUBLIC } from './auth.constants.js';

/** Opts a route out of authentication. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export type AuthUser = AuthSession['user'];

/** Injects the authenticated Better Auth user. */
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  const req = ctx.switchToHttp().getRequest<{ user: AuthUser }>();
  return req.user;
});
