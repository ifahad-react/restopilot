import {
  BadRequestException,
  type CallHandler,
  ConflictException,
  type ExecutionContext,
  Injectable,
  Logger,
  type NestInterceptor,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { ClsService } from 'nestjs-cls';
import { from, type Observable, of, switchMap, catchError, throwError } from 'rxjs';
import { HEADERS } from '@restopilot/shared';
import type { RequestContext } from '../../common/context/request-context.js';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { IDEMPOTENT } from './idempotent.decorator.js';
import { isValidIdempotencyKey, requestHash } from './request-hash.js';

const RETENTION_MS = 72 * 60 * 60 * 1000; // long enough for a POS to be offline over a weekend
const STALE_LOCK_MS = 2 * 60 * 1000;

@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  private readonly logger = new Logger(IdempotencyInterceptor.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
    private readonly cls: ClsService<RequestContext>,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const enabled = this.reflector.getAllAndOverride<boolean>(IDEMPOTENT, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!enabled) return next.handle();

    const req = context.switchToHttp().getRequest<Request>();
    const res = context.switchToHttp().getResponse<Response>();
    const rawKey = req.headers[HEADERS.idempotencyKey];
    const key = Array.isArray(rawKey) ? rawKey[0] : rawKey;
    if (!key || !isValidIdempotencyKey(key)) {
      throw new BadRequestException({
        code: 'IDEMPOTENCY_KEY_REQUIRED',
        message: `This endpoint requires a valid ${HEADERS.idempotencyKey} header`,
      });
    }

    const tenantId = this.cls.get('tenantId') ?? null;
    const userId = this.cls.get('userId') ?? null;
    const scope = tenantId ?? `user:${userId}`;
    const path = req.originalUrl.split('?')[0] ?? req.path;
    const hash = requestHash(req.method, path, req.body);

    return from(this.claim({ scope, key, tenantId, userId, method: req.method, path, hash })).pipe(
      switchMap((claim) => {
        if (claim.kind === 'replay') {
          res.status(claim.status);
          res.setHeader('Idempotent-Replayed', 'true');
          return of(claim.body);
        }
        return next.handle().pipe(
          // Failed requests release the key so the client can retry with the same key.
          catchError((error: unknown) =>
            from(
              this.prisma.idempotencyRecord
                .delete({ where: { id: claim.id } })
                .catch(() => undefined),
            ).pipe(switchMap(() => throwError(() => error))),
          ),
          // The handler's work is committed at this point, so a failure to store the
          // response must neither release the key (a retry would run it twice) nor
          // turn the success into an error.
          switchMap((body) =>
            from(
              this.prisma.idempotencyRecord
                .update({
                  where: { id: claim.id },
                  data: {
                    status: 'COMPLETED',
                    responseCode: res.statusCode,
                    responseBody: (body === undefined
                      ? Prisma.JsonNull
                      : JSON.parse(JSON.stringify(body))) as Prisma.InputJsonValue,
                    completedAt: new Date(),
                  },
                })
                .catch((error: unknown) => {
                  this.logger.error(
                    `Failed to store idempotent response for record ${claim.id}`,
                    error instanceof Error ? error.stack : String(error),
                  );
                }),
            ).pipe(switchMap(() => of(body))),
          ),
        );
      }),
    );
  }

  private async claim(input: {
    scope: string;
    key: string;
    tenantId: string | null;
    userId: string | null;
    method: string;
    path: string;
    hash: string;
  }): Promise<{ kind: 'execute'; id: string } | { kind: 'replay'; status: number; body: unknown }> {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const record = await this.prisma.idempotencyRecord.create({
          data: {
            scope: input.scope,
            key: input.key,
            tenantId: input.tenantId,
            userId: input.userId,
            method: input.method,
            path: input.path,
            requestHash: input.hash,
            expiresAt: new Date(Date.now() + RETENTION_MS),
          },
          select: { id: true },
        });
        return { kind: 'execute', id: record.id };
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002')
          throw error;
      }

      const existing = await this.prisma.idempotencyRecord.findUnique({
        where: { scope_key: { scope: input.scope, key: input.key } },
      });
      if (!existing) continue; // released between our insert and read — try again
      if (existing.requestHash !== input.hash) {
        throw new UnprocessableEntityException({
          code: 'IDEMPOTENCY_KEY_REUSED',
          message: 'This idempotency key was already used with a different request',
        });
      }
      if (existing.status === 'COMPLETED') {
        return {
          kind: 'replay',
          status: existing.responseCode ?? 200,
          body: existing.responseBody,
        };
      }
      if (Date.now() - existing.createdAt.getTime() > STALE_LOCK_MS) {
        // The original request died mid-flight; release its lock and retry once.
        await this.prisma.idempotencyRecord.deleteMany({
          where: { id: existing.id, status: 'IN_PROGRESS' },
        });
        continue;
      }
      throw new ConflictException({
        code: 'IDEMPOTENCY_IN_PROGRESS',
        message: 'A request with this idempotency key is still being processed',
      });
    }
    throw new ConflictException({ code: 'IDEMPOTENCY_IN_PROGRESS', message: 'Please retry' });
  }
}
