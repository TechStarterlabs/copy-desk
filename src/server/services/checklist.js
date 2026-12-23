// Per-brand checklist (hidden in the UI: audits replaced it; the tables and this API are kept). The predefined items
// (src/server/catalog/checklist-items.js) plus the brand's own custom items, each either open or ticked by someone at
// some time. Access follows the brand: whoever may see the brand (getBrand applies the role rule) may tick, untick and
// add custom items. A custom item can be deleted by the person who added it or by an admin. Every write returns the
// whole checklist, so the page also picks up other people's changes.
import { isAdmin } from '@/server/auth/roles.js';
import { PREDEFINED_ITEMS, PREDEFINED_KEYS, customKey, predefinedKey } from '@/server/catalog/checklist-items.js';
import { isUniqueViolation } from '@/server/db/errors.js';
import { prisma } from '@/server/db/prisma.js';
import { HttpError } from '@/server/http/errors.js';
import { getBrand } from '@/server/services/brands.js';

const LABEL_MAX = 120;
const MAX_CUSTOM = 100;
const personSelect = { select: { id: true, name: true, email: true, avatarUrl: true } };

/** The brand's checklist: { items, done, total }. */
export async function getChecklist(user, brandId) {
  const brand = await getBrand(user, brandId); // 404 if this person may not see it
  const [custom, ticks] = await Promise.all([
    prisma.checklistCustomItem.findMany({ where: { brandId: brand.id }, include: { createdBy: personSelect }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
    prisma.checklistTick.findMany({ where: { brandId: brand.id }, include: { doneBy: personSelect } }),
  ]);
  const tickBy = new Map(ticks.map((t) => [t.itemKey, { at: t.doneAt, by: t.doneBy }]));
  const items = [
    ...PREDEFINED_ITEMS.map((i) => {
      const key = predefinedKey(i.key);
      return { key, label: i.label, custom: false, addedBy: null, addedAt: null, canDelete: false, done: tickBy.get(key) || null };
    }),
    ...custom.map((c) => {
      const key = customKey(c.id);
      return {
        key,
        label: c.label,
        custom: true,
        addedBy: c.createdBy,
        addedAt: c.createdAt,
        canDelete: isAdmin(user) || c.createdById === user.id,
        done: tickBy.get(key) || null,
      };
    }),
  ];
  return { brandId: brand.id, items, done: items.filter((i) => i.done).length, total: items.length };
}

// Resolves an item key to an item of this brand, or 404.
async function findItem(brandId, key) {
  const k = String(key || '');
  if (PREDEFINED_KEYS.includes(k)) return { key: k, custom: null };
  const m = /^c:(\d{1,9})$/.exec(k);
  if (m) {
    const c = await prisma.checklistCustomItem.findFirst({ where: { id: Number(m[1]), brandId }, select: { id: true, createdById: true } });
    if (c) return { key: k, custom: c };
  }
  throw new HttpError(404, 'That checklist item no longer exists. Reload the page.');
}

/** Tick (done=true) or untick an item. Ticking an already-ticked item keeps the original who/when. */
export async function setItemDone(user, brandId, key, done) {
  const brand = await getBrand(user, brandId);
  if (typeof done !== 'boolean') throw new HttpError(400, 'Send done: true or false.');
  const item = await findItem(brand.id, key);
  if (done) {
    await prisma.checklistTick.createMany({ data: [{ brandId: brand.id, itemKey: item.key, doneById: user.id }], skipDuplicates: true });
  } else {
    await prisma.checklistTick.deleteMany({ where: { brandId: brand.id, itemKey: item.key } });
  }
  return getChecklist(user, brand.id);
}

/** Add a custom item to this brand's checklist. */
export async function addCustomItem(user, brandId, rawLabel) {
  const brand = await getBrand(user, brandId);
  if (typeof rawLabel !== 'string') throw new HttpError(400, 'Give the item a name.', { field: 'label' });
  const label = rawLabel.replace(/\s+/g, ' ').trim();
  if (!label) throw new HttpError(400, 'Give the item a name.', { field: 'label' });
  if (label.length > LABEL_MAX) throw new HttpError(400, `Keep it under ${LABEL_MAX} characters.`, { field: 'label' });
  const duplicate = () => new HttpError(409, 'That item is already on the checklist.', { field: 'label' });
  if (PREDEFINED_ITEMS.some((i) => i.label.toLowerCase() === label.toLowerCase())) throw duplicate();
  if ((await prisma.checklistCustomItem.count({ where: { brandId: brand.id } })) >= MAX_CUSTOM) {
    throw new HttpError(400, `A brand can have at most ${MAX_CUSTOM} custom items.`, { field: 'label' });
  }
  // Case-insensitive uniqueness per brand is enforced by the database (checklist_custom_label).
  await prisma.checklistCustomItem.create({ data: { brandId: brand.id, label, createdById: user.id } }).catch((e) => {
    throw isUniqueViolation(e) ? duplicate() : e;
  });
  return getChecklist(user, brand.id);
}

/** Delete a custom item (its creator or an admin). Predefined items can't be deleted per brand. */
export async function deleteCustomItem(user, brandId, key) {
  const brand = await getBrand(user, brandId);
  const item = await findItem(brand.id, key);
  if (!item.custom) throw new HttpError(400, 'Predefined items can’t be removed. Untick it instead.');
  if (!isAdmin(user) && item.custom.createdById !== user.id) throw new HttpError(403, 'Only the person who added this item, or an admin, can remove it.');
  await prisma.$transaction([
    prisma.checklistTick.deleteMany({ where: { brandId: brand.id, itemKey: item.key } }),
    prisma.checklistCustomItem.delete({ where: { id: item.custom.id } }),
  ]);
  return getChecklist(user, brand.id);
}
