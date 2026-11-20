// e2e tests run against a real PostgreSQL + Redis (docker compose or CI services).
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL ??= 'warn';
process.env.DATABASE_URL ??=
  'postgresql://restopilot:restopilot@localhost:5432/restopilot?schema=public';
process.env.REDIS_URL ??= 'redis://localhost:6379';
process.env.BETTER_AUTH_SECRET ??= 'test-secret-test-secret-test-secret-123';
process.env.BETTER_AUTH_URL ??= 'http://localhost:4000';
process.env.WEB_ORIGIN ??= 'http://localhost:3000';
