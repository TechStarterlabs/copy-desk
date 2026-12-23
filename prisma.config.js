// Prisma CLI settings (prisma generate / migrate). The app itself connects in src/server/db/prisma.js.
// The CLI doesn't read .env on its own, so it's loaded here (Next.js loads .env for the app).
import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: {
    url: process.env.DATABASE_URL,
    // Optional: a throwaway database `prisma migrate diff --from-migrations` replays the migrations into.
    // `prisma migrate dev` creates its own temporary one when this is unset.
    shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL || undefined,
  },
});
