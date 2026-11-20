import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import { ClsServiceManager } from 'nestjs-cls';
import type { ApiErrorBody } from '@restopilot/shared';

interface PrismaKnownError {
  name: string;
  code: string;
  meta?: Record<string, unknown>;
}

function isPrismaKnownError(error: unknown): error is PrismaKnownError {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { name?: string }).name === 'PrismaClientKnownRequestError' &&
    typeof (error as { code?: unknown }).code === 'string'
  );
}

const STATUS_CODES: Partial<Record<number, string>> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  422: 'UNPROCESSABLE_ENTITY',
  429: 'TOO_MANY_REQUESTS',
};

/** Single error envelope for every failure: `{ error: { code, message, requestId, details? } }`. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http') throw exception;
    const res = host.switchToHttp().getResponse<Response>();
    const requestId = ClsServiceManager.getClsService().getId();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let body: ApiErrorBody['error'] = { code: 'INTERNAL_ERROR', message: 'Internal server error' };

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const response = exception.getResponse();
      if (typeof response === 'object' && response !== null) {
        const r = response as { code?: string; message?: string | string[]; details?: unknown };
        body = {
          code: r.code ?? STATUS_CODES[status] ?? 'ERROR',
          message: Array.isArray(r.message)
            ? r.message.join(', ')
            : (r.message ?? exception.message),
          details: r.details,
        };
      } else {
        body = { code: STATUS_CODES[status] ?? 'ERROR', message: String(response) };
      }
    } else if (isPrismaKnownError(exception)) {
      if (exception.code === 'P2002') {
        status = HttpStatus.CONFLICT;
        body = {
          code: 'ALREADY_EXISTS',
          message: 'A record with these values already exists',
          details: exception.meta,
        };
      } else if (exception.code === 'P2025') {
        status = HttpStatus.NOT_FOUND;
        body = { code: 'NOT_FOUND', message: 'Record not found' };
      } else if (exception.code === 'P2003') {
        status = HttpStatus.CONFLICT;
        body = { code: 'REFERENCE_CONFLICT', message: 'Related record is missing or still in use' };
      }
    }

    if (status >= 500) this.logger.error(exception);

    res.status(status).json({ error: { ...body, requestId } } satisfies ApiErrorBody);
  }
}
