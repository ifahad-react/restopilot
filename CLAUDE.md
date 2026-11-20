# Working in this repository

- The approved stack is in `docs/TECH_STACK.md`. Do not add technologies outside it (and never .NET/C#) without explicit approval.
- Read `docs/ARCHITECTURE.md` before changing the API pipeline, tenancy, RBAC or offline sync.
- API folders follow the NestJS module-based layout in `docs/ARCHITECTURE.md` (`src/modules/<module>/<module>.{module,controller,service}.ts`), not a layer-based layout.
- Business logic lives only in `apps/api`. `packages/shared` holds contracts (schemas, permissions, ids), not logic.
- Tenant data is read and written only through `prisma.scoped()`; mutating endpoints that create records use `@Idempotent()`.
- Records that a POS may create offline take a client-generated UUIDv7 as primary key.
- Every write that changes business state records an audit entry inside the same transaction.
- API source uses ESM: relative imports end in `.js`.
- Checks: `pnpm lint && pnpm typecheck && pnpm test`; API e2e: `pnpm test:e2e` (needs PostgreSQL + Redis).
