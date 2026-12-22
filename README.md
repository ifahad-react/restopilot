# RestoPilot

**Multi-tenant restaurant management and POS platform for Saudi Arabia.**
Built for restaurants, cafés and bakeries, with full Arabic (RTL) and English (LTR) support.

نظام إدارة المطاعم والكاشير، منصة SaaS متعددة المستأجرين للمطاعم والمقاهي والمخابز في السعودية.

> **Live demo:** _coming soon_ <!-- replace with the deployed URL -->

![CI](https://github.com/ifahad-react/restopilot/actions/workflows/ci.yml/badge.svg)

---

## Highlights

- **Multi-tenant by design.** Every operational record carries `tenant_id` (and `branch_id` where relevant). A Prisma client extension injects the tenant filter into every query, so a missing `where` clause cannot leak another tenant's data.
- **Fine-grained RBAC.** Permissions are scoped per tenant and per branch. System roles (owner, admin, branch manager, cashier, kitchen) plus custom roles, with protection against privilege escalation by delegated admins.
- **Offline-first POS foundation.** Device-generated UUIDv7 ids, an IndexedDB outbox with ordered background sync, exponential backoff, and `Idempotency-Key` replay on the API so retries never create duplicates.
- **Safe concurrency.** Optimistic locking through a `version` column (409 on conflict) and transactional writes.
- **Append-only audit log.** Every state-changing write records actor, entity, before/after snapshots and request id in the same transaction; a database trigger blocks updates.
- **Real-time updates** through Socket.IO with tenant and branch rooms.
- **Production concerns built in:** Redis-backed rate limiting, consistent error envelope, Zod-validated configuration, health checks, Docker images per app, and GitHub Actions CI.

## Tech stack

| Area           | Technology                                     |
| -------------- | ---------------------------------------------- |
| Frontend       | Next.js (App Router), React, TypeScript        |
| UI             | Tailwind CSS, shadcn/ui                        |
| State          | Zustand, TanStack Query, React Hook Form + Zod |
| Backend        | NestJS (modular monolith), REST API            |
| Database       | PostgreSQL, Prisma ORM                         |
| Cache and jobs | Redis, BullMQ                                  |
| Real-time      | Socket.IO                                      |
| Authentication | Better Auth                                    |
| Testing        | Vitest, Playwright                             |
| DevOps         | Docker, Docker Compose, GitHub Actions         |

## Project structure

```
apps/
  api/        NestJS API: auth, tenants, branches, roles, members, devices, audit log
  web/        Next.js app: Arabic / English, onboarding, dashboard, offline outbox
packages/
  shared/     Shared contracts: Zod schemas, permission catalog, UUIDv7 ids
docs/         Architecture and tech stack decisions
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the request pipeline, tenancy model, RBAC and offline sync design.

## Getting started

### Requirements

- Node.js 22.12+ and pnpm 10 (`corepack enable`)
- Docker (for PostgreSQL and Redis)

### Run locally

```bash
pnpm install
docker compose up -d postgres redis          # PostgreSQL 17 + Redis 7

cp apps/api/.env.example apps/api/.env       # then set BETTER_AUTH_SECRET
cp apps/web/.env.example apps/web/.env.local

pnpm --filter @restopilot/shared build
pnpm db:migrate                              # apply Prisma migrations
pnpm dev                                     # API on :4000, web on :3000
```

Open http://localhost:3000, create an account, then create your business.

### Environment variables

`apps/api/.env.example`

```env
NODE_ENV=development
PORT=4000
DATABASE_URL=postgresql://restopilot:restopilot@localhost:5432/restopilot?schema=public
REDIS_URL=redis://localhost:6379
BETTER_AUTH_SECRET=change-me-to-a-long-random-string-at-least-32-chars   # openssl rand -base64 32
BETTER_AUTH_URL=http://localhost:4000
WEB_ORIGIN=http://localhost:3000
RATE_LIMIT_PER_MINUTE=300
LOG_LEVEL=debug
```

`apps/web/.env.example`

```env
NEXT_PUBLIC_API_URL=http://localhost:4000
```

### Run the full stack in Docker

```bash
BETTER_AUTH_SECRET=$(openssl rand -base64 32) docker compose --profile app up --build
```

Migrations run automatically before the API starts.

## Scripts

| Command                        | What it does                                    |
| ------------------------------ | ----------------------------------------------- |
| `pnpm dev`                     | Run every app in watch mode                     |
| `pnpm build`                   | Build shared, API and web                       |
| `pnpm lint` / `pnpm typecheck` | Static checks                                   |
| `pnpm test`                    | Unit tests (Vitest)                             |
| `pnpm test:e2e`                | API end-to-end tests against PostgreSQL + Redis |

## API at a glance

- Auth (Better Auth): `/api/auth/sign-up/email`, `/api/auth/sign-in/email`, `/api/auth/get-session`
- REST: `/api/v1/me`, `tenants`, `branches`, `roles`, `members`, `devices`, `audit-logs`, `health`
- Tenant-scoped calls send `x-tenant-id` (and `x-branch-id` where relevant)
- Create mutations send `Idempotency-Key` (UUIDv7)
- Errors: `{ "error": { "code", "message", "requestId", "details?" } }`

## Roadmap

- [x] Multi-tenant foundation, auth, RBAC, branches, devices, audit log
- [x] Offline outbox and background sync on the web app
- [ ] Menu, orders and kitchen display (KDS)
- [ ] Payments (mada, Visa, Mastercard, Apple Pay)
- [ ] ZATCA Phase 2 e-invoicing and VAT
- [ ] Inventory and reports

## Author

**Fahad Alshahrani**, Full-Stack Developer
[LinkedIn](https://www.linkedin.com/in/ifahad-react) · [GitHub](https://github.com/ifahad-react)
