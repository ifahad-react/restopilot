import { scopeArgs } from './tenant-scope.js';

const T = 'tenant-1';

describe('scopeArgs', () => {
  it('adds tenantId to reads, updates and deletes on scoped models', () => {
    for (const op of [
      'findMany',
      'findFirst',
      'findUnique',
      'count',
      'updateMany',
      'update',
      'delete',
      'deleteMany',
    ]) {
      expect(scopeArgs('Branch', op, { where: { id: 'b1' } }, T).where).toEqual({
        id: 'b1',
        tenantId: T,
      });
    }
  });

  it('overrides a tenantId supplied by the caller', () => {
    expect(scopeArgs('Role', 'findMany', { where: { tenantId: 'other' } }, T).where).toEqual({
      tenantId: T,
    });
  });

  it('adds a where clause when none is given', () => {
    expect(scopeArgs('Membership', 'findMany', undefined, T).where).toEqual({ tenantId: T });
  });

  it('stamps tenantId on creates, createMany and upserts', () => {
    expect(scopeArgs('Branch', 'create', { data: { code: 'B1', tenantId: 'x' } }, T).data).toEqual({
      code: 'B1',
      tenantId: T,
    });
    expect(
      scopeArgs('RoleAssignment', 'createMany', { data: [{ a: 1 }, { a: 2 }] }, T).data,
    ).toEqual([
      { a: 1, tenantId: T },
      { a: 2, tenantId: T },
    ]);
    const upsert = scopeArgs(
      'Device',
      'upsert',
      { where: { id: 'd' }, create: { id: 'd' }, update: {} },
      T,
    );
    expect(upsert.where).toEqual({ id: 'd', tenantId: T });
    expect(upsert.create).toEqual({ id: 'd', tenantId: T });
  });

  it('leaves global models untouched', () => {
    expect(scopeArgs('User', 'findMany', { where: { email: 'a' } }, T)).toEqual({
      where: { email: 'a' },
    });
    expect(scopeArgs('Tenant', 'findUnique', { where: { id: 't' } }, T)).toEqual({
      where: { id: 't' },
    });
  });
});
