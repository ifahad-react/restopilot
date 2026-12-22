<div align="center">

# RestoPilot

**Multi-tenant restaurant management and POS platform for Saudi Arabia**

نظام إدارة المطاعم والكاشير للمطاعم والمقاهي والمخابز في السعودية

[![CI](https://github.com/ifahad-react/restopilot/actions/workflows/ci.yml/badge.svg)](https://github.com/ifahad-react/restopilot/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-000000?logo=nextdotjs&logoColor=white)
![NestJS](https://img.shields.io/badge/NestJS-E0234E?logo=nestjs&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-2D3748?logo=prisma&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-DC382D?logo=redis&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)

[Overview](#overview) •
[Features](#features) •
[Tech stack](#tech-stack) •
[Getting started](#getting-started) •
[Architecture](#architecture) •
[Roadmap](#roadmap)

</div>

---

## Overview

RestoPilot is a SaaS platform that lets restaurant owners run every branch from one place: staff, roles, devices and point of sale. It is built Arabic-first (RTL) with full English (LTR) support, and designed so the cashier keeps working even when the internet drops.

> **Live demo:** _coming soon_

<!--
## Screenshots

| Dashboard | Onboarding |
| --------- | ---------- |
| ![Dashboard](docs/screenshots/dashboard.png) | ![Onboarding](docs/screenshots/onboarding.png) |
-->

## Features

|     | Feature                 | What it means                                                                                            |
| :-: | ----------------------- | -------------------------------------------------------------------------------------------------------- |
| 🏢  | **Multi-tenant**        | Each business is fully isolated. A Prisma extension adds the tenant filter to every query automatically. |
| 🔐  | **Role-based access**   | Owner, admin, branch manager, cashier and kitchen roles, plus custom roles, scoped per branch.           |
| 📴  | **Offline-first POS**   | Sales are queued on the device (IndexedDB) and synced in order when the connection returns.              |
| 🔁  | **No duplicate writes** | Every create carries an `Idempotency-Key`, so retries replay the stored response.                        |
| ⚖️  | **Safe concurrency**    | Optimistic locking with a `version` column returns `409` on conflicting edits.                           |
| 📜  | **Audit log**           | Append-only log of every change: who, what, before and after.                                            |
| ⚡  | **Real-time**           | Live updates per tenant and branch through Socket.IO.                                                    |
| 🌐  | **Arabic and English**  | Full RTL and LTR layouts with a locale switcher.                                                         |
| 🛡️  | **Production ready**    | Redis rate limiting, validated config, health checks, Docker images and CI.                              |

## Tech stack

| Layer              | Technology                                                       |
| ------------------ | ---------------------------------------------------------------- |
| **Frontend**       | Next.js (App Router), React, TypeScript, Tailwind CSS, shadcn/ui |
| **State**          | Zustand, TanStack Query, React Hook Form, Zod                    |
| **Backend**        | NestJS (modular monolith), REST API                              |
| **Database**       | PostgreSQL, Prisma ORM                                           |
| **Cache and jobs** | Redis, BullMQ                                                    |
| **Real-time**      | Socket.IO                                                        |
| **Auth**           | Better Auth                                                      |
| **Testing**        | Vitest, Playwright                                               |
| **DevOps**         | Docker, Docker Compose, GitHub Actions                           |

## Getting started

### Prerequisites

- Node.js **22.12+**
- pnpm **10** (`corepack enable`)
- Docker

### 1. Install and start services

```bash
git clone https://github.com/ifahad-react/restopilot.git
cd restopilot
pnpm install
docker compose up -d postgres redis
```

### 2. Configure environment

```bash
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
```

Set `BETTER_AUTH_SECRET` in `apps/api/.env`:

```bash
openssl rand -base64 32
```

<details>
<summary><b>All environment variables</b></summary>

**`apps/api/.env`**

| Variable                | Example                                                                      | Description                           |
| ----------------------- | ---------------------------------------------------------------------------- | ------------------------------------- |
| `NODE_ENV`              | `development`                                                                | Runtime mode                          |
| `PORT`                  | `4000`                                                                       | API port                              |
| `DATABASE_URL`          | `postgresql://restopilot:restopilot@localhost:5432/restopilot?schema=public` | PostgreSQL connection                 |
| `REDIS_URL`             | `redis://localhost:6379`                                                     | Redis connection                      |
| `BETTER_AUTH_SECRET`    | _32+ random chars_                                                           | Session signing secret                |
| `BETTER_AUTH_URL`       | `http://localhost:4000`                                                      | Public URL of the API                 |
| `WEB_ORIGIN`            | `http://localhost:3000`                                                      | Allowed web origins (comma separated) |
| `RATE_LIMIT_PER_MINUTE` | `300`                                                                        | Requests per minute per client        |
| `LOG_LEVEL`             | `debug`                                                                      | Log level                             |

**`apps/web/.env.local`**

| Variable              | Example                 | Description                 |
| --------------------- | ----------------------- | --------------------------- |
| `NEXT_PUBLIC_API_URL` | `http://localhost:4000` | API URL used by the browser |

</details>

### 3. Migrate and run

```bash
pnpm --filter @restopilot/shared build
pnpm db:migrate
pnpm dev
```

| App | URL                   |
| --- | --------------------- |
| Web | http://localhost:3000 |
| API | http://localhost:4000 |

Open the web app, create an account, then create your business.

### Run everything in Docker

```bash
BETTER_AUTH_SECRET=$(openssl rand -base64 32) docker compose --profile app up --build
```

## Scripts

| Command          | Description                                       |
| ---------------- | ------------------------------------------------- |
| `pnpm dev`       | Run all apps in watch mode                        |
| `pnpm build`     | Build shared, API and web                         |
| `pnpm lint`      | Lint all packages                                 |
| `pnpm typecheck` | Type-check all packages                           |
| `pnpm test`      | Unit tests (Vitest)                               |
| `pnpm test:e2e`  | API end-to-end tests (needs PostgreSQL and Redis) |

## Architecture

```
restopilot/
├── apps/
│   ├── api/        NestJS API: auth, tenants, branches, roles, members, devices, audit
│   └── web/        Next.js app: Arabic / English UI, onboarding, dashboard, offline sync
├── packages/
│   └── shared/     Shared contracts: Zod schemas, permissions, UUIDv7 ids
└── docs/           Architecture and tech stack decisions
```

**Request flow in the API**

```
Request → Rate limit → Auth → Tenant & permission check → Idempotency → Controller → Service → Prisma (tenant scoped)
```

Full design notes: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

<details>
<summary><b>API at a glance</b></summary>

- **Auth:** `/api/auth/sign-up/email`, `/api/auth/sign-in/email`, `/api/auth/get-session`
- **REST:** `/api/v1/me`, `tenants`, `branches`, `roles`, `members`, `devices`, `audit-logs`, `health`
- **Headers:** `x-tenant-id`, `x-branch-id`, `Idempotency-Key`
- **Errors:** `{ "error": { "code", "message", "requestId", "details?" } }`

</details>

## Roadmap

- [x] Multi-tenant foundation, authentication and RBAC
- [x] Branches, members, devices and audit log
- [x] Offline outbox with background sync
- [ ] Menu, orders and kitchen display (KDS)
- [ ] Payments: mada, Visa, Mastercard, Apple Pay
- [ ] ZATCA Phase 2 e-invoicing and VAT
- [ ] Inventory and reports

## Author

<div align="center">

**Fahad Alshahrani**
Full-Stack Developer

[![LinkedIn](https://img.shields.io/badge/LinkedIn-0A66C2?logo=linkedin&logoColor=white)](https://www.linkedin.com/in/ifahad-react)
[![GitHub](https://img.shields.io/badge/GitHub-181717?logo=github&logoColor=white)](https://github.com/ifahad-react)

</div>
