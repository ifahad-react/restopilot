import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { Agent } from 'supertest';
import { HEADERS, uuidv7 } from '@restopilot/shared';
import { createApp } from '../src/bootstrap.js';

/**
 * Critical-path tests for the foundation: sign-up, onboarding, tenant isolation,
 * branch-scoped RBAC, idempotent replays, optimistic locking and audit logging.
 */
describe('Foundation (e2e)', () => {
  let app: INestApplication;
  const run = uuidv7().slice(-12);

  async function signUp(name: string): Promise<{ agent: Agent; email: string }> {
    const agent = request.agent(app.getHttpServer());
    const email = `${name}-${run}@example.test`;
    await agent
      .post('/api/auth/sign-up/email')
      .set('origin', 'http://localhost:3000')
      .send({ name, email, password: 'Str0ng-passw0rd!' })
      .expect(200);
    return { agent, email };
  }

  async function onboard(agent: Agent, slug: string) {
    const res = await agent
      .post('/api/v1/tenants')
      .set(HEADERS.idempotencyKey, uuidv7())
      .send({
        slug,
        name: { ar: 'مطعم تجريبي', en: 'Demo' },
        firstBranch: { code: 'MAIN', name: { ar: 'الفرع الرئيسي' } },
      })
      .expect(201);
    return res.body as { tenant: { id: string }; branch: { id: string; version: number } };
  }

  beforeAll(async () => {
    app = await createApp({ logger: false });
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('rejects unauthenticated requests', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/me').expect(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('runs the onboarding → access → audit flow with tenant isolation', async () => {
    const owner = await signUp('owner');
    const outsider = await signUp('outsider');
    const { tenant, branch } = await onboard(owner.agent, `demo-${run}`);
    const scoped = (agent: Agent, method: 'get' | 'post' | 'patch' | 'put', url: string) =>
      agent[method](url).set(HEADERS.tenant, tenant.id);

    // Owner sees their tenant and branch.
    const me = await owner.agent.get('/api/v1/me').expect(200);
    expect(me.body.tenants.map((t: { id: string }) => t.id)).toContain(tenant.id);
    const branches = await scoped(owner.agent, 'get', '/api/v1/branches').expect(200);
    expect(branches.body).toHaveLength(1);

    // A user from outside cannot read the tenant, even knowing its id.
    await scoped(outsider.agent, 'get', '/api/v1/branches').expect(403);
    await scoped(outsider.agent, 'get', '/api/v1/tenants/current').expect(403);

    // Idempotent create: same key + same body replays; same key + other body is rejected.
    const key = uuidv7();
    const body = { code: 'NORTH', name: { ar: 'فرع الشمال' } };
    const first = await scoped(owner.agent, 'post', '/api/v1/branches')
      .set(HEADERS.idempotencyKey, key)
      .send(body)
      .expect(201);
    const replay = await scoped(owner.agent, 'post', '/api/v1/branches')
      .set(HEADERS.idempotencyKey, key)
      .send(body)
      .expect(201);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(replay.body.id).toBe(first.body.id);
    await scoped(owner.agent, 'post', '/api/v1/branches')
      .set(HEADERS.idempotencyKey, key)
      .send({ ...body, code: 'OTHER' })
      .expect(422);
    await scoped(owner.agent, 'post', '/api/v1/branches').send(body).expect(400); // key required
    const north = first.body as { id: string };

    // Optimistic locking: stale version → 409.
    await scoped(owner.agent, 'patch', `/api/v1/branches/${branch.id}`)
      .send({ version: 0, city: 'Riyadh' })
      .expect(200);
    const stale = await scoped(owner.agent, 'patch', `/api/v1/branches/${branch.id}`)
      .send({ version: 0, city: 'Jeddah' })
      .expect(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');

    // Give the outsider a branch-manager role on the NORTH branch only.
    const roles = await scoped(owner.agent, 'get', '/api/v1/roles').expect(200);
    const manager = roles.body.find((r: { key: string }) => r.key === 'branch_manager');
    await scoped(owner.agent, 'post', '/api/v1/members')
      .set(HEADERS.idempotencyKey, uuidv7())
      .send({ email: outsider.email, assignments: [{ roleId: manager.id, branchId: north.id }] })
      .expect(201);

    // They now see only their branch, can update it, but not the main branch or tenant-only actions.
    const visible = await scoped(outsider.agent, 'get', '/api/v1/branches').expect(200);
    expect(visible.body.map((b: { id: string }) => b.id)).toEqual([north.id]);
    await scoped(outsider.agent, 'patch', `/api/v1/branches/${north.id}`)
      .send({ version: 0, city: 'Tabuk' })
      .expect(200);
    await scoped(outsider.agent, 'patch', `/api/v1/branches/${branch.id}`)
      .send({ version: 1, city: 'Dammam' })
      .expect(403);
    await scoped(outsider.agent, 'get', '/api/v1/branches')
      .set(HEADERS.branch, branch.id)
      .expect(403);
    await scoped(outsider.agent, 'post', '/api/v1/branches')
      .set(HEADERS.idempotencyKey, uuidv7())
      .send({ code: 'X', name: { ar: 'س' } })
      .expect(403);
    await scoped(outsider.agent, 'get', '/api/v1/audit-logs').expect(403);

    // Device registration (offline-sync unit) is branch-scoped and replay-safe.
    const deviceId = uuidv7();
    const device = await scoped(outsider.agent, 'post', '/api/v1/devices')
      .set(HEADERS.branch, north.id)
      .set(HEADERS.idempotencyKey, uuidv7())
      .send({ id: deviceId, name: 'POS 1', type: 'POS' })
      .expect(201);
    expect(device.body).toMatchObject({ id: deviceId, branchId: north.id, lastSyncSeq: '0' });

    // Re-registering a device that belongs to a branch the caller cannot manage must not
    // move it into the caller's branch.
    const mainDeviceId = uuidv7();
    await scoped(owner.agent, 'post', '/api/v1/devices')
      .set(HEADERS.branch, branch.id)
      .set(HEADERS.idempotencyKey, uuidv7())
      .send({ id: mainDeviceId, name: 'Main POS', type: 'POS' })
      .expect(201);
    await scoped(outsider.agent, 'post', '/api/v1/devices')
      .set(HEADERS.branch, north.id)
      .set(HEADERS.idempotencyKey, uuidv7())
      .send({ id: mainDeviceId, name: 'Hijacked', type: 'POS' })
      .expect(403);
    const mainDevices = await scoped(owner.agent, 'get', '/api/v1/devices')
      .set(HEADERS.branch, branch.id)
      .expect(200);
    expect(mainDevices.body).toEqual([
      expect.objectContaining({ id: mainDeviceId, name: 'Main POS', branchId: branch.id }),
    ]);

    // Every change above is in the audit log.
    const audit = await scoped(owner.agent, 'get', '/api/v1/audit-logs?limit=50').expect(200);
    const actions = audit.body.items.map((e: { action: string }) => e.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'tenant.created',
        'branch.created',
        'branch.updated',
        'member.added',
        'device.registered',
      ]),
    );

    // Paging follows the returned cursor; a malformed cursor is a 400, not a 500.
    const page = await scoped(owner.agent, 'get', '/api/v1/audit-logs?limit=1').expect(200);
    expect(page.body.nextCursor).toEqual(expect.any(String));
    const next = await scoped(
      owner.agent,
      'get',
      `/api/v1/audit-logs?limit=1&cursor=${page.body.nextCursor}`,
    ).expect(200);
    expect(next.body.items[0].id < page.body.nextCursor).toBe(true);
    const bad = await scoped(owner.agent, 'get', '/api/v1/audit-logs?cursor=not-a-uuid').expect(
      400,
    );
    expect(bad.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('does not let delegated admins grant permissions they do not hold', async () => {
    const owner = await signUp('grantor');
    const delegate = await signUp('delegate');
    const { tenant } = await onboard(owner.agent, `grant-${run}`);
    const scoped = (agent: Agent, method: 'get' | 'post' | 'patch' | 'put', url: string) =>
      agent[method](url).set(HEADERS.tenant, tenant.id);

    // A custom "people admin" role that may manage members and roles, nothing else.
    const peopleAdmin = await scoped(owner.agent, 'post', '/api/v1/roles')
      .set(HEADERS.idempotencyKey, uuidv7())
      .send({
        key: 'people_admin',
        name: { ar: 'مسؤول الموظفين' },
        permissions: ['member.read', 'member.manage', 'role.read', 'role.manage'],
      })
      .expect(201);
    const member = await scoped(owner.agent, 'post', '/api/v1/members')
      .set(HEADERS.idempotencyKey, uuidv7())
      .send({ email: delegate.email, assignments: [{ roleId: peopleAdmin.body.id }] })
      .expect(201);
    const roles = await scoped(owner.agent, 'get', '/api/v1/roles').expect(200);
    const admin = roles.body.find((r: { key: string }) => r.key === 'admin');

    // Assigning the all-permissions admin role (here: to themselves) is an escalation.
    const escalate = await scoped(
      delegate.agent,
      'put',
      `/api/v1/members/${member.body.id}/assignments`,
    )
      .send({ assignments: [{ roleId: admin.id }] })
      .expect(403);
    expect(escalate.body.error.code).toBe('FORBIDDEN');

    // So is widening a role, or creating one, beyond the caller's own permissions.
    await scoped(delegate.agent, 'patch', `/api/v1/roles/${peopleAdmin.body.id}`)
      .send({ version: peopleAdmin.body.version, permissions: ['member.manage', 'audit.read'] })
      .expect(403);
    await scoped(delegate.agent, 'post', '/api/v1/roles')
      .set(HEADERS.idempotencyKey, uuidv7())
      .send({ key: 'auditor', name: { ar: 'مدقق' }, permissions: ['audit.read'] })
      .expect(403);
    await scoped(delegate.agent, 'get', '/api/v1/audit-logs').expect(403);

    // Granting permissions they do hold still works.
    await scoped(delegate.agent, 'post', '/api/v1/roles')
      .set(HEADERS.idempotencyKey, uuidv7())
      .send({ key: 'member_viewer', name: { ar: 'عارض الموظفين' }, permissions: ['member.read'] })
      .expect(201);
  });

  it('does not let delegated admins revoke or edit access they do not hold', async () => {
    const owner = await signUp('revoker');
    const delegate = await signUp('revoke-delegate');
    const manager = await signUp('revoke-manager');
    const { tenant } = await onboard(owner.agent, `revoke-${run}`);
    const scoped = (
      agent: Agent,
      method: 'get' | 'post' | 'patch' | 'put' | 'delete',
      url: string,
    ) => agent[method](url).set(HEADERS.tenant, tenant.id);

    const peopleAdmin = await scoped(owner.agent, 'post', '/api/v1/roles')
      .set(HEADERS.idempotencyKey, uuidv7())
      .send({
        key: 'people_admin',
        name: { ar: 'مسؤول الموظفين' },
        permissions: ['member.read', 'member.manage', 'role.read', 'role.manage'],
      })
      .expect(201);
    const auditor = await scoped(owner.agent, 'post', '/api/v1/roles')
      .set(HEADERS.idempotencyKey, uuidv7())
      .send({ key: 'auditor', name: { ar: 'مدقق' }, permissions: ['audit.read'] })
      .expect(201);
    const roles = await scoped(owner.agent, 'get', '/api/v1/roles').expect(200);
    const admin = roles.body.find((r: { key: string }) => r.key === 'admin');
    await scoped(owner.agent, 'post', '/api/v1/members')
      .set(HEADERS.idempotencyKey, uuidv7())
      .send({ email: delegate.email, assignments: [{ roleId: peopleAdmin.body.id }] })
      .expect(201);
    const managerMember = await scoped(owner.agent, 'post', '/api/v1/members')
      .set(HEADERS.idempotencyKey, uuidv7())
      .send({ email: manager.email, assignments: [{ roleId: admin.id }] })
      .expect(201);
    const viewer = await scoped(delegate.agent, 'post', '/api/v1/roles')
      .set(HEADERS.idempotencyKey, uuidv7())
      .send({ key: 'member_viewer', name: { ar: 'عارض الموظفين' }, permissions: ['member.read'] })
      .expect(201);

    // Demoting a member whose access exceeds the caller's is rejected.
    await scoped(delegate.agent, 'put', `/api/v1/members/${managerMember.body.id}/assignments`)
      .send({ assignments: [{ roleId: viewer.body.id }] })
      .expect(403);
    // As is stripping or deleting a role that carries permissions the caller lacks.
    await scoped(delegate.agent, 'patch', `/api/v1/roles/${admin.id}`)
      .send({ version: admin.version, permissions: ['member.read'] })
      .expect(403);
    await scoped(delegate.agent, 'delete', `/api/v1/roles/${auditor.body.id}`).expect(403);

    // Nothing changed: the manager still holds admin, and both roles are intact.
    const members = await scoped(owner.agent, 'get', '/api/v1/members').expect(200);
    const stillAdmin = members.body.find((m: { id: string }) => m.id === managerMember.body.id);
    expect(stillAdmin.assignments.map((a: { roleId: string }) => a.roleId)).toEqual([admin.id]);
    const after = await scoped(owner.agent, 'get', '/api/v1/roles').expect(200);
    const adminAfter = after.body.find((r: { id: string }) => r.id === admin.id);
    expect(adminAfter.permissions).toEqual(admin.permissions);
    expect(after.body.some((r: { id: string }) => r.id === auditor.body.id)).toBe(true);

    // Managing access within the caller's own permissions still works.
    await scoped(delegate.agent, 'patch', `/api/v1/roles/${viewer.body.id}`)
      .send({ version: viewer.body.version, permissions: ['member.read', 'role.read'] })
      .expect(200);
    await scoped(delegate.agent, 'delete', `/api/v1/roles/${viewer.body.id}`).expect(204);
  });

  it('keeps tenants isolated from each other', async () => {
    const a = await signUp('alpha');
    const b = await signUp('bravo');
    const ta = await onboard(a.agent, `alpha-${run}`);
    const tb = await onboard(b.agent, `bravo-${run}`);

    // Using your own tenant header with another tenant's branch id finds nothing.
    await a.agent
      .get(`/api/v1/branches/${tb.branch.id}`)
      .set(HEADERS.tenant, ta.tenant.id)
      .expect(404);
    await a.agent
      .patch(`/api/v1/branches/${tb.branch.id}`)
      .set(HEADERS.tenant, ta.tenant.id)
      .send({ version: 0, city: 'Hacked' })
      .expect(404);
    const untouched = await b.agent
      .get(`/api/v1/branches/${tb.branch.id}`)
      .set(HEADERS.tenant, tb.tenant.id)
      .expect(200);
    expect(untouched.body.city).toBeNull();

    // And another tenant's header is rejected outright.
    await a.agent.get('/api/v1/branches').set(HEADERS.tenant, tb.tenant.id).expect(403);
  });
});
