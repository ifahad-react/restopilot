import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';

export const notFound = (entity: string) =>
  new NotFoundException({ code: 'NOT_FOUND', message: `${entity} not found` });

export const forbidden = (message = 'You do not have permission to perform this action') =>
  new ForbiddenException({ code: 'FORBIDDEN', message });

export const versionConflict = (entity: string) =>
  new ConflictException({
    code: 'VERSION_CONFLICT',
    message: `${entity} was modified by someone else. Reload and try again.`,
  });
