// Applies pending Prisma migrations (prisma/migrations) to DATABASE_URL: `npm run db:migrate`.
// Run by `npm run dev` and by scripts/deploy.sh, so it is safe to run any number of times.
//
// One-time hand-over: databases made before Copy Desk used Prisma (production included) already have everything in
// prisma/migrations/0_init, applied by the old start-up migrator and recorded in its schema_migrations table. Such a
// database is "baselined" first: 0_init is marked as applied without running it, then the rest run normally.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import 'dotenv/config';
import pg from 'pg';

// The project's own Prisma CLI, run with this Node (no npx, no shell).
const prismaCli = createRequire(import.meta.url).resolve('prisma/build/index.js');

const LEGACY_VERSION = 8; // the number of migrations the old migrator had; 0_init is exactly those
const url = process.env.DATABASE_URL;
if (!url) {
  console.error('✖  DATABASE_URL is not set (put it in .env).');
  process.exit(1);
}

const prisma = (...args) => execFileSync(process.execPath, [prismaCli, ...args], { stdio: 'inherit' });

async function needsBaseline() {
  const db = new pg.Client({ connectionString: url, ssl: /^(1|true|yes|require)$/i.test(process.env.DATABASE_SSL || '') ? { rejectUnauthorized: false } : undefined });
  await db.connect();
  try {
    const exists = async (table) => (await db.query('SELECT to_regclass($1) IS NOT NULL AS ok', [`public.${table}`])).rows[0].ok;
    if (await exists('_prisma_migrations')) return false; // already managed by Prisma
    if (!(await exists('users'))) return false; // a new, empty database: 0_init will create everything
    const legacy = (await exists('schema_migrations')) ? (await db.query('SELECT coalesce(max(version), 0) AS v FROM schema_migrations')).rows[0].v : 0;
    if (legacy !== LEGACY_VERSION) {
      throw new Error(
        `This database has Copy Desk tables but is at old migration ${legacy}, not ${LEGACY_VERSION}. ` +
          'Start the previous version of the app once so it finishes its own migrations, then run this again.',
      );
    }
    return true;
  } finally {
    await db.end();
  }
}

try {
  if (await needsBaseline()) {
    console.log('[db] Existing Copy Desk database found: marking the baseline migration (0_init) as already applied.');
    prisma('migrate', 'resolve', '--applied', '0_init');
  }
  prisma('migrate', 'deploy');
} catch (e) {
  console.error(`✖  Database migration failed: ${e.message}`);
  process.exit(1);
}
