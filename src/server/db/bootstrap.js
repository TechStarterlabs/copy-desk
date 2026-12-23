// Start-up work against the database, once per server process (src/instrumentation.js → src/server/startup.js; route
// handlers and pages await the same promise through ready()).
//
// The schema itself is NOT changed here any more: Prisma Migrate applies prisma/migrations (`npm run db:migrate` in
// development, scripts/deploy.sh in production). This only:
//   1. checks the tables exist (a clear message instead of a crash when the migrations haven't been run),
//   2. tidies up: expired sessions, and AI jobs that were running when the server last stopped (they can't finish),
//   3. syncs src/server/auth/allowlist.js into users.
import { normalizedAllowlist } from '@/server/auth/allowlist.js';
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
 * Makes users match the allowlist: adds new people, updates names/designations/roles, and deactivates (and signs out)
 * anyone no longer listed. Their data stays.
 */
export async function syncAllowlist() {
  const list = normalizedAllowlist();
  const emails = list.map((p) => p.email);
  return prisma.$transaction(async (tx) => {
    for (const p of list) {
      const data = { name: p.name, designation: p.designation, role: p.role, active: true };
      await tx.user.upsert({ where: { email: p.email }, create: { email: p.email, ...data }, update: data });
    }
    const removed = await tx.user.findMany({ where: { active: true, email: { notIn: emails } }, select: { email: true } });
    if (removed.length) await tx.user.updateMany({ where: { email: { in: removed.map((u) => u.email) } }, data: { active: false } });
    await tx.session.deleteMany({ where: { user: { active: false } } });
    return { listed: list.length, admins: list.filter((p) => p.role === 'admin').length, deactivated: removed.map((u) => u.email) };
  });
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
      console.log(`[db] PostgreSQL ready · allowlist: ${s.listed} people (${s.admins} admins)${s.deactivated.length ? ` · deactivated: ${s.deactivated.join(', ')}` : ''}`);
      return s;
    })().catch((e) => {
      g.__copyDeskReady = null; // let the next request try again
      throw e;
    });
  }
  return g.__copyDeskReady;
}
