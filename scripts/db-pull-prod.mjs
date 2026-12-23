// npm run db:pull-prod — replace the LOCAL database with a copy of the production one.
// Production is only read (pg_dump over SSH); nothing is written there. Needs in .env:
//   PROD_SSH=root@<vps address>          SSH target (your SSH config supplies the key)
//   DATABASE_URL=postgres://…localhost…  the local database to overwrite
// Afterwards run `npm run dev`: it applies the Prisma migrations to the copy.
import 'dotenv/config';
import { execFileSync } from 'node:child_process';
import pg from 'pg';

const ssh = process.env.PROD_SSH;
const target = process.env.DATABASE_URL;
if (!ssh) throw new Error('Set PROD_SSH in .env (e.g. root@<vps address>).');
const url = new URL(target || '');
if (!['localhost', '127.0.0.1', '::1'].includes(url.hostname) || url.port === '5444') {
  throw new Error(`Refusing: DATABASE_URL must be a local database (got ${url.hostname}:${url.port}). This script overwrites it.`);
}
const dbName = url.pathname.slice(1);

console.log(`Dumping production over SSH (${ssh})…`);
const sql = execFileSync(
  'ssh',
  ['-o', 'BatchMode=yes', ssh, 'docker exec copy-desk-db pg_dump -U tsl_copy -d tsl_copy --no-owner --no-privileges --inserts'],
  { maxBuffer: 1024 * 1024 * 1024, encoding: 'utf8' },
)
  // psql-only meta-commands (\restrict, \connect…) can't be sent as SQL
  .split('\n')
  .filter((line) => !line.startsWith('\\'))
  .join('\n');
console.log(`Got ${(sql.length / 1024).toFixed(0)} KB. Replacing local database "${dbName}"…`);

const admin = new pg.Client({ connectionString: Object.assign(new URL(target), { pathname: '/postgres' }).toString() });
await admin.connect();
await admin.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
await admin.query(`CREATE DATABASE "${dbName}" ENCODING 'UTF8' TEMPLATE template0`);
await admin.end();

const db = new pg.Client({ connectionString: target });
await db.connect();
await db.query(sql);
await db.query("SELECT pg_catalog.set_config('search_path', 'public', false)"); // the dump clears it
const { rows } = await db.query(
  `SELECT (SELECT count(*) FROM users) AS users, (SELECT count(*) FROM brands) AS brands,
          (SELECT count(*) FROM chats) AS chats, (SELECT count(*) FROM audits) AS audits`,
);
await db.end();
console.log('Done. Local copy has', rows[0], '\nNext: npm run dev (applies the Prisma migrations to the copy).');
