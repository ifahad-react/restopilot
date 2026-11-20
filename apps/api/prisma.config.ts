import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    // Read lazily: `prisma generate` (CI typecheck, Docker build) runs without a database.
    // Commands that connect (migrate, studio) fail clearly if DATABASE_URL is missing.
    url: process.env.DATABASE_URL ?? '',
  },
});
