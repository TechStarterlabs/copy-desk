// Per-brand checklist: the predefined items (server/checklist-items.js) plus the brand's own custom items, each
// either open or ticked by someone at some time. Access follows the brand: whoever may see the brand (getBrand
// applies the role rule) may tick, untick and add custom items. A custom item can be deleted by the person who added
// it or by an admin. Every write returns the whole checklist, so the page also picks up other people's changes.
import { pool, q } from './db.js';
import { HttpError } from './auth.js';
import { getBrand } from './brands.js';
import { PREDEFINED_ITEMS, PREDEFINED_KEYS, customKey, predefinedKey } from './checklist-items.js';

const LABEL_MAX = 120;
const MAX_CUSTOM = 100;
const isAdmin = (user) => user?.effectiveRole === 'admin';

const person = (id, name, email, avatarUrl) => (id ? { id, name, email, avatarUrl } : null);

/** The brand's checklist: { items, done, total }. */
export async function getChecklist(user, brandId) {
  const brand = await getBrand(user, brandId); // 404 if this person may not see it
  const [custom, ticks] = await Promise.all([
    q(
      `SELECT c.id, c.label, c.created_at, u.id AS uid, u.name, u.email, u.avatar_url
       FROM checklist_custom_items c LEFT JOIN users u ON u.id = c.created_by
       WHERE c.brand_id = $1 ORDER BY c.created_at, c.id`,
      [brand.id],
    ),
    q(
      `SELECT t.item_key, t.done_at, u.id AS uid, u.name, u.email, u.avatar_url
       FROM checklist_ticks t LEFT JOIN users u ON u.id = t.done_by
       WHERE t.brand_id = $1`,
      [brand.id],
    ),
  ]);
  const tickBy = new Map(ticks.map((t) => [t.item_key, { at: t.done_at, by: person(t.uid, t.name, t.email, t.avatar_url) }]));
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
        addedBy: person(c.uid, c.name, c.email, c.avatar_url),
        addedAt: c.created_at,
        canDelete: isAdmin(user) || c.uid === user.id,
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
    const [c] = await q('SELECT id, created_by FROM checklist_custom_items WHERE id = $1 AND brand_id = $2', [Number(m[1]), brandId]);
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
    await q('INSERT INTO checklist_ticks (brand_id, item_key, done_by) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [brand.id, item.key, user.id]);
  } else {
    await q('DELETE FROM checklist_ticks WHERE brand_id = $1 AND item_key = $2', [brand.id, item.key]);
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
  if (PREDEFINED_ITEMS.some((i) => i.label.toLowerCase() === label.toLowerCase())) throw new HttpError(409, 'That item is already on the checklist.', { field: 'label' });
  const [{ n }] = await q('SELECT COUNT(*)::int AS n FROM checklist_custom_items WHERE brand_id = $1', [brand.id]);
  if (n >= MAX_CUSTOM) throw new HttpError(400, `A brand can have at most ${MAX_CUSTOM} custom items.`, { field: 'label' });
  await q('INSERT INTO checklist_custom_items (brand_id, label, created_by) VALUES ($1, $2, $3)', [brand.id, label, user.id]).catch((e) => {
    if (e.code === '23505') throw new HttpError(409, 'That item is already on the checklist.', { field: 'label' });
    throw e;
  });
  return getChecklist(user, brand.id);
}

/** Delete a custom item (its creator or an admin). Predefined items can't be deleted per brand. */
export async function deleteCustomItem(user, brandId, key) {
  const brand = await getBrand(user, brandId);
  const item = await findItem(brand.id, key);
  if (!item.custom) throw new HttpError(400, 'Predefined items can’t be removed. Untick it instead.');
  if (!isAdmin(user) && item.custom.created_by !== user.id) throw new HttpError(403, 'Only the person who added this item, or an admin, can remove it.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM checklist_ticks WHERE brand_id = $1 AND item_key = $2', [brand.id, item.key]);
    await client.query('DELETE FROM checklist_custom_items WHERE id = $1', [item.custom.id]);
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
  return getChecklist(user, brand.id);
}

/** Checklist progress for many brands at once (brand cards): Map brandId → { done, total }. */
export async function progressFor(brandIds) {
  const out = new Map(brandIds.map((id) => [id, { done: 0, total: PREDEFINED_ITEMS.length }]));
  if (!brandIds.length) return out;
  const [custom, ticks] = await Promise.all([
    q('SELECT brand_id, COUNT(*)::int AS n FROM checklist_custom_items WHERE brand_id = ANY($1::int[]) GROUP BY brand_id', [brandIds]),
    q(
      `SELECT t.brand_id, COUNT(*)::int AS n FROM checklist_ticks t
       WHERE t.brand_id = ANY($1::int[])
         AND (t.item_key = ANY($2::text[])
              OR EXISTS (SELECT 1 FROM checklist_custom_items c WHERE 'c:' || c.id = t.item_key AND c.brand_id = t.brand_id))
       GROUP BY t.brand_id`,
      [brandIds, PREDEFINED_KEYS],
    ),
  ]);
  for (const r of custom) out.get(r.brand_id).total += r.n;
  for (const r of ticks) out.get(r.brand_id).done = r.n;
  return out;
}
