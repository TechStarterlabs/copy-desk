// npm run db:local — a local Postgres for development, with nothing to install (embedded-postgres, a dev dependency).
// Data is kept in .local-db/ (not committed). Leave it running in its own terminal; Ctrl+C stops it.
// Matching .env line: DATABASE_URL=postgres://postgres:postgres@localhost:5432/tsl_copy
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';

const PORT = Number(process.env.LOCAL_DB_PORT || 5432);
const dir = new URL('../.local-db/', import.meta.url);
const pg = new EmbeddedPostgres({ databaseDir: fileURLToPath(dir), user: 'postgres', password: 'postgres', port: PORT, persistent: true,
  // UTF-8 like production (on Windows initdb would otherwise pick WIN1252, which can't store ₹ or Hindi).
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
});

if (!fs.existsSync(new URL('PG_VERSION', dir))) await pg.initialise();
await pg.start();
try {
  await pg.createDatabase('tsl_copy');
} catch {
  // already exists
}
console.log(`Local Postgres is running: postgres://postgres:postgres@localhost:${PORT}/tsl_copy (Ctrl+C to stop)`);

const stop = async () => {
  await pg.stop();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
setInterval(() => {}, 1 << 30);
