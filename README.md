# RestoPilot

نظام إدارة المطاعم والكاشير الذكي — منصة SaaS متعددة المستأجرين للمطاعم والمقاهي والمخابز في السعودية.

Multi-tenant restaurant management & POS SaaS for Saudi Arabia (Arabic / English).

- **التقنيات المعتمدة:** [docs/TECH_STACK.md](docs/TECH_STACK.md)
- **المعمارية:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

## Requirements

- Node.js 22.12+ and pnpm 10 (`corepack enable`)
- Docker (for PostgreSQL and Redis)

## Getting started

```bash
pnpm install
docker compose up -d postgres redis          # PostgreSQL 17 + Redis 7

cp apps/api/.env.example apps/api/.env       # set BETTER_AUTH_SECRET
cp apps/web/.env.example apps/web/.env.local

pnpm --filter @restopilot/shared build
pnpm db:migrate                              # apply Prisma migrations
pnpm dev                                     # api on :4000, web on :3000
```

Open http://localhost:3000 → create an account → create your business.

## Scripts

| Command                                                            | What it does                                    |
| ------------------------------------------------------------------ | ----------------------------------------------- |
| `pnpm dev`                                                         | Run every app in watch mode                     |
| `pnpm build`                                                       | Build shared, api and web                       |
| `pnpm lint` / `pnpm typecheck`                                     | Static checks                                   |
| `pnpm test`                                                        | Unit tests (Vitest)                             |
| `pnpm test:e2e`                                                    | API end-to-end tests against PostgreSQL + Redis |
| `pnpm --filter @restopilot/api prisma:migrate:dev --name <change>` | Create a migration                              |

## Running the full stack in Docker

```bash
BETTER_AUTH_SECRET=$(openssl rand -base64 32) docker compose --profile app up --build
```

Migrations run automatically (`migrate` service) before the API starts.

## API at a glance

- Auth (Better Auth): `/api/auth/sign-up/email`, `/api/auth/sign-in/email`, `/api/auth/get-session`, …
- REST: `/api/v1/...` — `me`, `tenants`, `branches`, `roles`, `members`, `devices`, `audit-logs`, `health`
- Tenant-scoped calls send `x-tenant-id` (and `x-branch-id` where relevant).
- Mutations that create records send `Idempotency-Key` (UUIDv7).
- Errors: `{ "error": { "code", "message", "requestId", "details?" } }`
