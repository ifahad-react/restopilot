import { BadRequestException, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { ClsServiceManager } from 'nestjs-cls';
import { AllExceptionsFilter } from './all-exceptions.filter.js';
import { notFound } from './errors.js';

vi.spyOn(ClsServiceManager, 'getClsService').mockReturnValue({ getId: () => 'req-1' } as never);
vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

function run(exception: unknown) {
  const res = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  const host = { getType: () => 'http', switchToHttp: () => ({ getResponse: () => res }) };
  new AllExceptionsFilter().catch(exception, host as never);
  return { status: res.status.mock.calls[0]?.[0], body: res.json.mock.calls[0]?.[0] };
}

/** Shape of a PrismaClientKnownRequestError raised through @prisma/adapter-pg. */
function prismaError(code: string, meta?: Record<string, unknown>) {
  return Object.assign(new Error('prisma'), {
    name: 'PrismaClientKnownRequestError',
    code,
    meta,
  });
}

describe('AllExceptionsFilter', () => {
  it('keeps the code, message and details of an application HttpException', () => {
    expect(run(notFound('Branch'))).toEqual({
      status: 404,
      body: { error: { code: 'NOT_FOUND', message: 'Branch not found', requestId: 'req-1' } },
    });
  });

  it('joins array messages and falls back to the status code name', () => {
    const { status, body } = run(new BadRequestException(['a is required', 'b is invalid']));
    expect(status).toBe(400);
    expect(body.error).toMatchObject({
      code: 'BAD_REQUEST',
      message: 'a is required, b is invalid',
    });
  });

  it('wraps a string HttpException response', () => {
    expect(run(new HttpException('Slow down', HttpStatus.TOO_MANY_REQUESTS))).toEqual({
      status: 429,
      body: { error: { code: 'TOO_MANY_REQUESTS', message: 'Slow down', requestId: 'req-1' } },
    });
  });

  it('maps a unique violation to 409 without exposing database internals', () => {
    const { status, body } = run(
      prismaError('P2002', {
        modelName: 'User',
        driverAdapterError: {
          name: 'DriverAdapterError',
          cause: {
            originalCode: '23505',
            originalMessage: 'duplicate key value violates unique constraint "users_email_key"',
            kind: 'UniqueConstraintViolation',
            constraint: { index: 'users_email_key' },
            table: 'users',
          },
        },
      }),
    );
    expect(status).toBe(409);
    expect(body).toEqual({
      error: {
        code: 'ALREADY_EXISTS',
        message: 'A record with these values already exists',
        requestId: 'req-1',
      },
    });
    expect(JSON.stringify(body)).not.toMatch(/users_email_key|23505|driverAdapterError/);
  });

  it('maps a missing record to 404 and a foreign key violation to 409', () => {
    expect(run(prismaError('P2025'))).toMatchObject({
      status: 404,
      body: { error: { code: 'NOT_FOUND' } },
    });
    expect(run(prismaError('P2003', { field_name: 'branch_id' }))).toEqual({
      status: 409,
      body: {
        error: {
          code: 'REFERENCE_CONFLICT',
          message: 'Related record is missing or still in use',
          requestId: 'req-1',
        },
      },
    });
  });

  it('hides unexpected errors behind a generic 500', () => {
    expect(run(new Error('connect ECONNREFUSED 10.0.0.5:5432'))).toEqual({
      status: 500,
      body: {
        error: { code: 'INTERNAL_ERROR', message: 'Internal server error', requestId: 'req-1' },
      },
    });
    expect(run(prismaError('P2034'))).toMatchObject({
      status: 500,
      body: { error: { code: 'INTERNAL_ERROR' } },
    });
  });

  it('rethrows outside HTTP so other transports handle their own errors', () => {
    const error = new Error('ws');
    const host = { getType: () => 'ws' };
    expect(() => new AllExceptionsFilter().catch(error, host as never)).toThrow(error);
  });
});
