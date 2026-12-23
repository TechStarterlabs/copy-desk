// Brands and who is assigned to them. Every function that returns data for a person takes their user object and
// applies the role rule itself, so a route can't forget it:
//   admin (effective role) → every brand, any status
//   member                 → only brands they are assigned to AND that are Active (Fulfilled/Rejected drop out; data kept)
// The team list and per-person assignments live in src/server/services/team.js.
import { isAdmin, requireAdmin } from '@/server/auth/roles.js';
import { isUniqueViolation } from '@/server/db/errors.js';
import { prisma } from '@/server/db/prisma.js';
import { HttpError } from '@/server/http/errors.js';
import { byText, parseId, parseIdList } from '@/server/utils/ids.js';
import { normalizeUrl } from '@/server/web/urlSafety.js';

export const STATUSES = ['active', 'fulfilled', 'rejected'];
export const STATUS_LABEL = { active: 'Active', fulfilled: 'Fulfilled', rejected: 'Rejected' };
const LIMITS = { name: 80, client: 80, brief: 4000, website: 300 };

// ---------- validation ----------
export function cleanBrandInput(input, { partial = false } = {}) {
  const out = {};
  const text = (k) => {
    if (input[k] === undefined) return;
    if (typeof input[k] !== 'string') throw new HttpError(400, `${k} must be text.`, { field: k });
    const v = k === 'brief' ? input[k].replace(/\r\n/g, '\n').trim() : input[k].replace(/\s+/g, ' ').trim();
    if (v.length > LIMITS[k]) throw new HttpError(400, `Keep the ${k} under ${LIMITS[k]} characters.`, { field: k });
    out[k] = v;
  };
  text('name');
  text('client');
  text('brief');
  text('website');
  if (out.website) {
    try {
      out.website = normalizeUrl(out.website).href;
    } catch {
      throw new HttpError(400, 'That website address doesn’t look right. Example: https://brand.com', { field: 'website' });
    }
  }
  if (input.status !== undefined) {
    if (!STATUSES.includes(input.status)) throw new HttpError(400, 'Status must be Active, Fulfilled or Rejected.', { field: 'status' });
    out.status = input.status;
  }
  if (!partial || out.name !== undefined) if (!out.name) throw new HttpError(400, 'Please give the brand a name.', { field: 'name' });
  return out;
}

const uniqueName = (e) => {
  if (isUniqueViolation(e)) throw new HttpError(409, 'A brand with this name already exists.', { field: 'name' });
  throw e;
};

// ---------- reads ----------
/** Prisma filter: brands this person may see right now. */
export const visibleBrandWhere = (user) => (isAdmin(user) ? {} : { status: 'active', members: { some: { userId: user.id } } });

// A brand with its assigned (active) people and a summary of its guideline (never the PDF itself).
const brandSelect = {
  id: true,
  name: true,
  client: true,
  brief: true,
  briefSource: true,
  website: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  statusChangedAt: true,
  members: {
    where: { user: { active: true } },
    select: { user: { select: { id: true, name: true, email: true, designation: true, avatarUrl: true, role: true } } },
  },
  // pdfSize is set whenever a PDF is stored, so it says whether there is one without loading the file.
  guideline: { select: { jobStatus: true, jobKind: true, jobStage: true, pdfSize: true, pdfOrigin: true } },
};

const toBrand = (b) =>
  b && {
    id: b.id,
    name: b.name,
    client: b.client,
    brief: b.brief,
    briefSource: b.briefSource, // 'ai' = written by the AI from the website / guideline PDF
    website: b.website,
    status: b.status,
    members: b.members.map((m) => m.user).sort(byText((u) => u.name)),
    // Summary for the Brands table (details: GET .../guideline).
    guideline: b.guideline
      ? { status: b.guideline.jobStatus, kind: b.guideline.jobKind, stage: b.guideline.jobStage, hasPdf: b.guideline.pdfSize != null, origin: b.guideline.pdfOrigin }
      : { status: 'idle', hasPdf: false },
    createdAt: b.createdAt,
    updatedAt: b.updatedAt,
    statusChangedAt: b.statusChangedAt,
  };

/** What needs an admin's attention, across all Active brands (whatever the filter). */
async function attentionCounts() {
  const active = await prisma.brand.findMany({
    where: { status: 'active' },
    select: { brief: true, members: { where: { user: { active: true } }, select: { userId: true }, take: 1 }, guideline: { select: { pdfSize: true, jobStatus: true } } },
  });
  return {
    unassigned: active.filter((b) => !b.members.length).length,
    noBrief: active.filter((b) => !b.brief.trim()).length,
    noGuidelines: active.filter((b) => !(b.guideline && (b.guideline.pdfSize != null || b.guideline.jobStatus === 'working'))).length,
  };
}

/** Brands this person may see. Admins can filter by status ('all' or one of STATUSES); members always get Active. */
export async function listBrands(user, { status = 'active' } = {}) {
  if (isAdmin(user)) {
    const where = status === 'all' ? {} : { status: STATUSES.includes(status) ? status : 'active' };
    const [rows, grouped, attention] = await Promise.all([
      prisma.brand.findMany({ where, select: brandSelect, orderBy: { updatedAt: 'desc' } }),
      prisma.brand.groupBy({ by: ['status'], _count: { _all: true } }),
      attentionCounts(),
    ]);
    const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
    for (const g of grouped) counts[g.status] = g._count._all;
    return { brands: rows.map(toBrand), counts, attention };
  }
  const rows = await prisma.brand.findMany({ where: visibleBrandWhere(user), select: brandSelect });
  return { brands: rows.map(toBrand).sort(byText((b) => b.name)) };
}

/** One brand, or 404 if it doesn't exist OR this person may not see it (members can't tell the difference). */
export async function getBrand(user, id) {
  const brandId = parseId(id, 'Brand not found.');
  const b = await prisma.brand.findFirst({ where: { id: brandId, ...visibleBrandWhere(user) }, select: brandSelect });
  if (!b) throw new HttpError(404, 'Brand not found.');
  return toBrand(b);
}

// ---------- writes (admin only: the routes check, and so do these) ----------
export async function createBrand(user, input) {
  requireAdmin(user);
  const b = cleanBrandInput(input);
  const created = await prisma.brand
    .create({
      data: { name: b.name, client: b.client || '', brief: b.brief || '', website: b.website || '', status: b.status || 'active', createdById: user.id, updatedById: user.id },
      select: { id: true },
    })
    .catch(uniqueName);
  return getBrand(user, created.id);
}

export async function updateBrand(user, id, input) {
  requireAdmin(user);
  const current = await getBrand(user, id);
  const next = { ...current, ...cleanBrandInput(input, { partial: true }) };
  const now = new Date();
  await prisma.brand
    .update({
      where: { id: current.id },
      data: {
        name: next.name,
        client: next.client,
        brief: next.brief,
        status: next.status,
        website: next.website || '',
        updatedById: user.id,
        updatedAt: now,
        // A brief a person edits becomes theirs: the AI won't rewrite it any more.
        ...(next.brief !== current.brief ? { briefSource: 'manual' } : {}),
        ...(next.status !== current.status ? { statusChangedAt: now } : {}),
      },
    })
    .catch(uniqueName);
  return getBrand(user, current.id);
}

export async function deleteBrand(user, id) {
  requireAdmin(user);
  const current = await getBrand(user, id);
  await prisma.brand.delete({ where: { id: current.id } });
  return { ok: true, name: current.name };
}

/** Replace the set of people assigned to one brand (brand page). */
export async function setBrandMembers(admin, brandId, userIds) {
  requireAdmin(admin);
  const brand = await getBrand(admin, brandId);
  const ids = parseIdList(userIds, 'user ids');
  if (ids.length && (await prisma.user.count({ where: { active: true, id: { in: ids } } })) !== ids.length) {
    throw new HttpError(400, 'One of those people is not on the Copy Desk allowlist.');
  }
  await prisma.$transaction([
    prisma.brandMember.deleteMany({ where: { brandId: brand.id, userId: { notIn: ids } } }),
    prisma.brandMember.createMany({ data: ids.map((userId) => ({ brandId: brand.id, userId, assignedById: admin.id })), skipDuplicates: true }),
  ]);
  return getBrand(admin, brand.id);
}
