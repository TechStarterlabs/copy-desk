// The team (admins only): everyone on the allowlist with their brands, and per-person brand assignments.
// People themselves are added and removed in src/server/auth/allowlist.js, not here.
import { requireAdmin } from '@/server/auth/roles.js';
import { prisma } from '@/server/db/prisma.js';
import { HttpError } from '@/server/http/errors.js';
import { byText, parseIdList } from '@/server/utils/ids.js';

/** Everyone on the allowlist with their brands: admins first, then by name. */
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
    users: users.map(({ memberships, ...u }) => ({ ...u, brands: memberships.map((m) => m.brand).sort(byText((b) => b.name)) })),
  };
}

/** Replace the set of brands one person is assigned to (Team view). Brands not in the list are unassigned. */
export async function setUserBrands(admin, userId, brandIds) {
  requireAdmin(admin);
  const uid = Number(userId);
  const ids = parseIdList(brandIds, 'brand ids');
  const target = Number.isInteger(uid) && uid > 0 ? await prisma.user.findUnique({ where: { id: uid }, select: { active: true } }) : null;
  if (!target?.active) throw new HttpError(404, 'That person is not on the Copy Desk allowlist.');
  if (ids.length && (await prisma.brand.count({ where: { id: { in: ids } } })) !== ids.length) {
    throw new HttpError(400, 'One of those brands no longer exists. Reload and try again.');
  }
  await prisma.$transaction([
    prisma.brandMember.deleteMany({ where: { userId: uid, brandId: { notIn: ids } } }),
    prisma.brandMember.createMany({ data: ids.map((brandId) => ({ brandId, userId: uid, assignedById: admin.id })), skipDuplicates: true }),
  ]);
  return (await listTeam(admin)).users.find((u) => u.id === uid);
}
