// Start-up work against the database, once per server process (src/instrumentation.js → src/server/startup.js; route
// handlers and pages await the same promise through ready()).
//
// The schema itself is NOT changed here any more: Prisma Migrate applies prisma/migrations (`npm run db:migrate` in
// development, scripts/deploy.sh in production). This only:
//   1. checks the tables exist (a clear message instead of a crash when the migrations haven't been run),
//   2. tidies up: expired sessions, and AI jobs that were running when the server last stopped (they can't finish),
//   3. adds the people in src/server/auth/allowlist.js who are not in users yet (a starting list: after that, admins
//      manage people on the Team page), and keeps the permanent admin active and admin.
import { normalizedAllowlist, PERMANENT_ADMIN } from '@/server/auth/allowlist.js';
import { isMissingTable } from './errors.js';
import { prisma } from './prisma.js';

const RESTARTED_GUIDELINE = 'The server restarted while this was running. Please try again.';
const RESTARTED_AUDIT = 'The server restarted while this audit was running. Please run it again.';

async function tidyUp() {
  await prisma.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  await prisma.brandGuideline.updateMany({ where: { jobStatus: 'working' }, data: { jobStatus: 'error', jobError: RESTARTED_GUIDELINE } });
  await prisma.audit.updateMany({ where: { status: 'working' }, data: { status: 'error', error: RESTARTED_AUDIT, finishedAt: new Date() } });
}

/**
 * Seeds users from the allowlist file: people who are not in the database yet are added. Anyone already there (active
 * or removed) is left exactly as the Team page last set them. The permanent admin is always active and admin.
 */
export async function syncAllowlist() {
  const list = normalizedAllowlist();
  const known = new Set((await prisma.user.findMany({ where: { email: { in: list.map((p) => p.email) } }, select: { email: true } })).map((u) => u.email));
  const added = list.filter((p) => !known.has(p.email));
  if (added.length) await prisma.user.createMany({ data: added.map((p) => ({ ...p, active: true })), skipDuplicates: true });
  await prisma.user.updateMany({ where: { email: PERMANENT_ADMIN }, data: { active: true, role: 'admin' } });
  await prisma.session.deleteMany({ where: { user: { active: false } } });
  const [people, admins] = await Promise.all([prisma.user.count({ where: { active: true } }), prisma.user.count({ where: { active: true, role: 'admin' } })]);
  return { people, admins, added: added.map((p) => p.email) };
}

/** Resolves when the database is usable. Runs the start-up work once per process; a failure is retried next time. */
export function ready() {
  const g = globalThis;
  if (!g.__copyDeskReady) {
    g.__copyDeskReady = (async () => {
      try {
        await tidyUp();
      } catch (e) {
        if (isMissingTable(e)) throw new Error('The database has no Copy Desk tables yet. Run `npm run db:migrate` (or scripts/deploy.sh on the server).');
        throw e;
      }
      const s = await syncAllowlist();
      console.log(`[db] PostgreSQL ready · team: ${s.people} people (${s.admins} admins)${s.added.length ? ` · added from allowlist.js: ${s.added.length}` : ''}`);
      return s;
    })().catch((e) => {
      g.__copyDeskReady = null; // let the next request try again
      throw e;
    });
  }
  return g.__copyDeskReady;
}
