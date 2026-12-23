// The Prisma Client (schema: prisma/schema.prisma), connected to PostgreSQL through the `pg` driver adapter.
// Connection: DATABASE_URL (e.g. postgres://localhost:5432/tsl_copy); DATABASE_SSL=true for hosted Postgres with TLS.
//
// One client per server process. `next dev` re-evaluates modules on every edit, so the client lives on globalThis
// instead of opening a new connection pool each time.
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '@/generated/prisma/client.ts';
import { config } from '@/server/config.js';

export { Prisma };

function createClient() {
  const adapter = new PrismaPg({
    connectionString: config.databaseUrl,
    max: 10,
    idleTimeoutMillis: 30000,
    ssl: config.databaseSsl ? { rejectUnauthorized: false } : undefined,
  });
  // Query errors are not logged here: they are thrown, and the ones the app expects (e.g. a duplicate brand name →
  // 409) are handled. Anything unexpected is logged by the route wrapper (src/server/http/route.js).
  return new PrismaClient({ adapter, log: ['warn'] });
}

export const prisma = (globalThis.__copyDeskPrisma ??= createClient());
