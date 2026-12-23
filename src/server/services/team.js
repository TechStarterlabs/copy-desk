// The team (admins only): who can sign in, their role and designation, and per-person brand assignments.
// src/server/auth/allowlist.js only seeds an empty database; after that, people are managed here (Team page).
import { PERMANENT_ADMIN } from '@/server/auth/allowlist.js';
import { requireAdmin } from '@/server/auth/roles.js';
import { config } from '@/server/config.js';
import { prisma } from '@/server/db/prisma.js';
import { HttpError } from '@/server/http/errors.js';
import { byText, parseIdList } from '@/server/utils/ids.js';

/** Everyone who can sign in, with their brands: admins first, then by name. */
export async function listTeam(admin) {
  requireAdmin(admin);
  const users = await prisma.user.findMany({
    where: { active: true },
    select: {
      id: true,
      name: true,
      email: true,
      designation: true,
      role: true,
      avatarUrl: true,
      lastLoginAt: true,
      memberships: { select: { brand: { select: { id: true, name: true, status: true } } } },
    },
  });
  const byName = byText((u) => u.name);
  users.sort((a, b) => (a.role === 'admin') === (b.role === 'admin') ? byName(a, b) : a.role === 'admin' ? -1 : 1);
  return {
    // locked: the permanent admin, who can't be removed or demoted
    users: users.map(({ memberships, ...u }) => ({ ...u, locked: u.email === PERMANENT_ADMIN, brands: memberships.map((m) => m.brand).sort(byText((b) => b.name)) })),
    domain: config.allowedDomain,
  };
}

/** Replace the set of brands one person is assigned to (Team view). Brands not in the list are unassigned. */
export async function setUserBrands(admin, userId, brandIds) {
  requireAdmin(admin);
  const uid = Number(userId);
  const ids = parseIdList(brandIds, 'brand ids');
  const target = Number.isInteger(uid) && uid > 0 ? await prisma.user.findUnique({ where: { id: uid }, select: { active: true } }) : null;
  if (!target?.active) throw new HttpError(404, 'That person is not on the Copy Desk team.');
  if (ids.length && (await prisma.brand.count({ where: { id: { in: ids } } })) !== ids.length) {
    throw new HttpError(400, 'One of those brands no longer exists. Reload and try again.');
  }
  await prisma.$transaction([
    prisma.brandMember.deleteMany({ where: { userId: uid, brandId: { notIn: ids } } }),
    prisma.brandMember.createMany({ data: ids.map((brandId) => ({ brandId, userId: uid, assignedById: admin.id })), skipDuplicates: true }),
  ]);
  return (await listTeam(admin)).users.find((u) => u.id === uid);
}

// ---------- People ----------

const LIMITS = { name: 80, designation: 80 };

/** Validates { name, designation, role } (and email when adding). Returns clean values or throws a 400 naming the field. */
function personInput(input, { withEmail }) {
  const out = {};
  const fail = (field, message) => {
    throw new HttpError(400, message, { field });
  };
  const text = (k, required) => {
    const v = String(input[k] ?? '').replace(/\s+/g, ' ').trim();
    if (required && !v) fail(k, `Enter the person’s ${k}.`);
    if (v.length > LIMITS[k]) fail(k, `Keep the ${k} under ${LIMITS[k]} characters.`);
    out[k] = v;
  };
  if (withEmail) {
    const email = String(input.email ?? '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('email', 'Enter a valid email address.');
    if (!email.endsWith(`@${config.allowedDomain}`)) fail('email', `Only @${config.allowedDomain} addresses can sign in.`);
    out.email = email;
  }
  text('name', true);
  text('designation', false);
  if (!['admin', 'member'].includes(input.role)) fail('role', 'Choose Admin or Member.');
  out.role = input.role;
  return out;
}

const teamEntry = async (admin, id) => (await listTeam(admin)).users.find((u) => u.id === id);

/**
 * Adds someone who can sign in. Someone removed earlier comes back with the new details, and with their old chats,
 * ticks and assignments.
 */
export async function addPerson(admin, input) {
  requireAdmin(admin);
  const p = personInput(input, { withEmail: true });
  const existing = await prisma.user.findUnique({ where: { email: p.email }, select: { id: true, active: true } });
  if (existing?.active) throw new HttpError(409, 'That person is already on the team.', { field: 'email' });
  const data = { name: p.name, designation: p.designation, role: p.role, active: true };
  const user = existing
    ? await prisma.user.update({ where: { id: existing.id }, data })
    : await prisma.user.create({ data: { email: p.email, ...data } });
  return { user: await teamEntry(admin, user.id) };
}

async function activePerson(userId) {
  const id = Number(userId);
  const user = Number.isInteger(id) && id > 0 ? await prisma.user.findUnique({ where: { id }, select: { id: true, email: true, active: true } }) : null;
  if (!user?.active) throw new HttpError(404, 'That person is not on the Copy Desk team.');
  return user;
}

/** Changes someone’s name, designation or role. The permanent admin stays admin, and admins can’t demote themselves. */
export async function updatePerson(admin, userId, input) {
  requireAdmin(admin);
  const target = await activePerson(userId);
  const p = personInput(input, { withEmail: false });
  if (p.role !== 'admin' && target.email === PERMANENT_ADMIN) throw new HttpError(400, `${PERMANENT_ADMIN} is always an admin.`, { field: 'role' });
  if (p.role !== 'admin' && target.id === admin.id) throw new HttpError(400, 'You can’t remove your own admin role. Ask another admin.', { field: 'role' });
  await prisma.$transaction([
    prisma.user.update({ where: { id: target.id }, data: p }),
    // A member who becomes admin (or back) starts fresh: no stale "view as member" sessions.
    prisma.session.updateMany({ where: { userId: target.id }, data: { viewAsMember: false } }),
  ]);
  return { user: await teamEntry(admin, target.id) };
}

/**
 * Removes someone: they are signed out and can no longer sign in. Their chats, ticks and brand assignments are kept
 * (inactive), so adding them again brings everything back.
 */
export async function removePerson(admin, userId) {
  requireAdmin(admin);
  const target = await activePerson(userId);
  if (target.email === PERMANENT_ADMIN) throw new HttpError(400, `${PERMANENT_ADMIN} can’t be removed.`);
  if (target.id === admin.id) throw new HttpError(400, 'You can’t remove yourself. Ask another admin.');
  await prisma.$transaction([prisma.user.update({ where: { id: target.id }, data: { active: false } }), prisma.session.deleteMany({ where: { userId: target.id } })]);
  return { ok: true };
}
