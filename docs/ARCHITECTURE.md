# Architecture — المعمارية

## Repository layout

```
apps/
  api/        NestJS modular monolith (REST, Prisma, Better Auth, BullMQ, Socket.IO)
  web/        Next.js App Router (Arabic RTL / English LTR, shadcn/ui, TanStack Query, Zustand)
packages/
  shared/     Framework-free contracts used by both apps: permission catalog, Zod schemas,
              UUIDv7 ids, header names, locales. No business logic.
docs/         TECH_STACK.md (source of truth), ARCHITECTURE.md
```

`apps/api` and `apps/web` build into separate Docker images and deploy independently.
The web app talks to the API only over HTTP (`NEXT_PUBLIC_API_URL`); it holds no secrets.

## API (`apps/api`)

```
src/
  config/          env validation (Zod) — the process refuses to start on bad config
  common/          request context (CLS), error envelope, Zod pipe, optimistic-lock helper
  infra/
    prisma/        PrismaService + tenant-scoped client (`prisma.scoped()`)
    redis/         shared ioredis connection
    queue/         BullMQ root + maintenance worker (idempotency cleanup)
    realtime/      Socket.IO gateway with tenant/branch rooms
    throttler/     Redis-backed rate-limit storage (shared across instances)
  modules/
    auth/          Better Auth instance, global AuthGuard, /me
    access/        AccessGuard, @TenantScoped, @RequirePermissions, AccessContext
    audit/         AuditService (append-only), GET /audit-logs
    idempotency/   @Idempotent interceptor (Idempotency-Key)
    tenants/       onboarding, tenant settings
    branches/      branch CRUD
    roles/         custom roles + permission catalog
    members/       memberships and branch-scoped role assignments
    devices/       POS / KDS device registration (unit of offline sync)
    health/        /health/live, /health/ready
```

`app.module.ts` wires the modules and global guards; `bootstrap.ts` builds the HTTP app (also
used by e2e tests); `main.ts` starts the server.

Each feature module owns its controller, service and (later) its tables. Modules talk to each
other through exported services, never through each other's tables. When a module genuinely
needs to scale separately it can be extracted, but not before.

### Folder convention (NestJS, module-based) — اتفاقية ترتيب الملفات

The API is organised **by business module, not by layer** (decided by Fahad, 2026-11-20).
Everything a feature needs lives in one folder, so a module can be read, changed or extracted
on its own.

| Folder                  | Holds                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------ |
| `src/config/`           | Environment and app-wide configuration                                                     |
| `src/common/`           | Cross-cutting code with no business meaning: request context, error filter, pipes, helpers |
| `src/infra/`            | Technical adapters: Prisma, Redis, BullMQ, Socket.IO, rate-limit storage                   |
| `src/modules/<module>/` | One business module per folder                                                             |

Inside a module, files are named `<module>.<kind>.ts`:

```
src/modules/branches/
  branches.module.ts        Nest module: imports, providers, exports
  branches.controller.ts    HTTP routes (decorators define the routes)
  branches.service.ts       business logic + Prisma access through prisma.scoped()
  dto/                      request/response DTOs that are API-only (optional)
  *.spec.ts                 unit tests next to the code they test
```

- **DTOs / validation:** payload schemas shared with the web app live in `packages/shared`
  (Zod) and are applied with `ZodPipe`; only API-internal shapes go in a module's `dto/`.
- Guards, interceptors and decorators belong to the module that owns the concern
  (`auth/`, `access/`, `idempotency/`) and are registered globally in `app.module.ts`.
- New modules (orders, payments, inventory, kds, …) follow the same shape.

### Request pipeline

1. **CLS middleware** assigns a request id (honours a valid `x-request-id`) and records ip / user agent.
2. **ThrottlerGuard** — per-client rate limit, counters in Redis. Better Auth has its own stricter
   limits on sign-in / sign-up.
3. **AuthGuard** — every route requires a Better Auth session unless marked `@Public()`.
4. **AccessGuard** — for `@TenantScoped()` / `@RequirePermissions()` routes:
   - `x-tenant-id` must belong to an **active membership** of the caller (same 403 for unknown
     tenants and non-members, so ids cannot be probed);
   - `x-branch-id`, if sent, must belong to that tenant **and** be accessible to the caller;
   - effective permissions are resolved and required permissions enforced.
5. **IdempotencyInterceptor** — for `@Idempotent()` routes (see below).
6. Controller → service. Services read tenant data **only** through `prisma.scoped()`.
7. **AllExceptionsFilter** — every error is `{ error: { code, message, requestId, details? } }`.

### Multi-tenancy and isolation

- Every operational table has `tenant_id`; branch-level tables also have `branch_id`.
- `prisma.scoped()` returns a Prisma client extension that **injects `tenantId` into every
  where clause and every create** for tenant-owned models (`infra/prisma/tenant-scope.ts`).
  Forgetting a filter cannot leak another tenant's rows.
- Global tables (users, sessions, tenants) are accessed with the base client only.
- Next hardening step when financial tables arrive: PostgreSQL Row-Level Security keyed on a
  `SET LOCAL app.tenant_id` inside each transaction, as a second line of defence.

### RBAC

- Permissions are `<resource>.<action>` strings defined in `packages/shared/src/permissions.ts`.
- A **role** is a named set of permissions per tenant. System roles (owner, admin,
  branch_manager, cashier, kitchen) are seeded on tenant creation; tenants can add custom roles.
- A **role assignment** grants a role to a member either **tenant-wide** (`branch_id = NULL`)
  or for **one branch**. A member can hold different roles in different branches.
- Branch-scoped assignments never grant tenant-only permissions (create branches, manage roles,
  manage members, read audit log).
- The owner always has every permission and cannot be demoted.
- Nobody but the owner can grant a permission they do not hold tenant-wide (assigning a role,
  creating a role or widening one), so delegated admins cannot escalate themselves or others.
- Route-level checks use `@RequirePermissions(...)`; checks that depend on a path parameter
  (e.g. "may update _this_ branch") use `AccessContext.assert(permission, branchId)`.

### Concurrency and transactions

- Writes that touch more than one row run in `$transaction`, together with their audit entry.
- Mutable aggregates carry a `version` column. Updates send the version they read; the API
  updates `WHERE id = ? AND version = ?` and returns **409 VERSION_CONFLICT** if it changed.
- Money will be stored as integer halalas. Inventory and financial postings will use
  transactions with row locks (`SELECT … FOR UPDATE`) or atomic increments.

### Audit log

`audit_logs` is append-only (a database trigger blocks `UPDATE`). Each entry records actor,
tenant, branch, device, action, entity, before/after snapshots, ip, user agent and request id.

## Offline-first POS design

The POS must create orders, payments and invoices with **no connection** and sync later.
The foundation is built for that from day one:

| Concern                     | Mechanism                                                                                                                                                                                                                                                                                                                  |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ids created offline         | **UUIDv7** generated on the device (`uuidv7()` in `@restopilot/shared`). Time-ordered, so they index well in PostgreSQL; globally unique, so terminals never collide. Tables that accept offline records take the client id as primary key.                                                                                |
| Safe retries                | Every mutation carries an **`Idempotency-Key`**. The API stores `(scope, key) → request hash + response`. Same key + same body → stored response is replayed (`Idempotent-Replayed: true`); same key + different body → 422; still running → 409 (client retries later). Records are kept 72 h and purged by a BullMQ job. |
| Durable queue on the device | **IndexedDB outbox** (`apps/web/src/lib/offline/outbox.ts`). Each write is saved before it is sent, with the tenant / branch / device it belongs to.                                                                                                                                                                       |
| Ordering                    | The outbox syncs strictly in local sequence and stops at the first retryable failure, so a payment never reaches the server before its order.                                                                                                                                                                              |
| Background sync             | `startBackgroundSync()` flushes on reconnect, on tab focus and every 15 s, with exponential backoff + jitter.                                                                                                                                                                                                              |
| Rejected writes             | Non-retryable errors (validation, permission, conflict) are parked as `rejected` for a manager to review rather than blocking the queue.                                                                                                                                                                                   |
| Devices                     | Each POS / KDS registers a **device** (`POST /devices`, id generated on the device). Requests carry `x-device-id`; the device row tracks `last_sync_seq` and `last_seen_at`.                                                                                                                                               |
| Conflicts                   | Offline-created records are append-only facts (an order, a payment) and never conflict. For shared mutable data (menu, prices, stock levels) the server is authoritative: clients send their `version` and receive 409 to refetch. Stock is adjusted by server-side deltas, never by overwriting totals.                   |
| Invoices / ZATCA            | Invoices created offline get a device-local counter and are signed / reported to ZATCA when they sync, as Phase 2 allows for simplified (B2C) invoices within 24 h.                                                                                                                                                        |

## Web (`apps/web`)

- Routes live under `src/app/[locale]/…`; `src/proxy.ts` redirects to `/ar` or `/en` using the
  `NEXT_LOCALE` cookie or `Accept-Language`. `<html dir>` is `rtl` for Arabic and `ltr` for English.
- Use logical Tailwind utilities (`ms-*`, `me-*`, `ps-*`, `text-start`) so layouts mirror automatically.
- Server state: TanStack Query via `api()` (`src/lib/api.ts`), which adds tenant / branch headers
  from the Zustand workspace store and an idempotency key to every mutation.
- Forms: React Hook Form + Zod; API payload schemas come from `@restopilot/shared`.
- Auth: Better Auth React client; the session is an HttpOnly cookie set by the API.
