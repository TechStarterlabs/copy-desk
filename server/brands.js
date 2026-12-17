// Brands, brand assignments and the team list. Every function that returns data for a person takes their user object
// and applies the role rule itself, so a route can't forget it:
//   admin (effective role) → every brand, any status
//   member                 → only brands they are assigned to AND that are Active (Fulfilled/Rejected drop out; data kept)
import { pool, q, one } from './db.js';
import { HttpError } from './auth.js';
import { normalizeUrl } from './urlSafety.js';

export const STATUSES = ['active', 'fulfilled', 'rejected'];
export const STATUS_LABEL = { active: 'Active', fulfilled: 'Fulfilled', rejected: 'Rejected' };
const LIMITS = { name: 80, client: 80, brief: 4000, website: 300 };

const isAdmin = (user) => user?.effectiveRole === 'admin';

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
  if (e.code === '23505') throw new HttpError(409, 'A brand with this name already exists.', { field: 'name' });
  throw e;
};

// ---------- reads ----------
// Brand row + its assigned (active) people, newest first within a status.
const brandSelect = `
  SELECT b.id, b.name, b.client, b.brief, b.brief_source, b.website, b.status, b.created_at, b.updated_at, b.status_changed_at,
         COALESCE((SELECT json_agg(json_build_object('id', u.id, 'name', u.name, 'email', u.email, 'designation', u.designation, 'avatarUrl', u.avatar_url, 'role', u.role) ORDER BY u.name)
                   FROM brand_members m JOIN users u ON u.id = m.user_id
                   WHERE m.brand_id = b.id AND u.active), '[]'::json) AS members,
         (SELECT json_build_object('status', g.job_status, 'kind', g.job_kind, 'stage', g.job_stage, 'hasPdf', g.pdf IS NOT NULL, 'origin', g.pdf_origin)
            FROM brand_guidelines g WHERE g.brand_id = b.id) AS guideline
  FROM brands b`;

const toBrand = (r) =>
  r && {
    id: r.id,
    name: r.name,
    client: r.client,
    brief: r.brief,
    briefSource: r.brief_source, // 'ai' = written by the AI from the website / guideline PDF
    website: r.website,
    status: r.status,
    members: r.members,
    guideline: r.guideline || { status: 'idle', hasPdf: false }, // summary for the Brands table (details: GET .../guideline)
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    statusChangedAt: r.status_changed_at,
  };

/** Brands this person may see. Admins can filter by status ('all' or one of STATUSES); members always get Active. */
export async function listBrands(user, { status = 'active' } = {}) {
  if (isAdmin(user)) {
    const where = status === 'all' ? '' : 'WHERE b.status = $1';
    const rows = await q(`${brandSelect} ${where} ORDER BY b.updated_at DESC`, status === 'all' ? [] : [STATUSES.includes(status) ? status : 'active']);
    const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
    for (const r of await q('SELECT status, COUNT(*)::int AS n FROM brands GROUP BY status')) counts[r.status] = r.n;
    // What needs an admin's attention, across all Active brands (whatever the filter).
    const attention = await one(`
      SELECT count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM brand_members m JOIN users u ON u.id = m.user_id WHERE m.brand_id = b.id AND u.active))::int AS unassigned,
             count(*) FILTER (WHERE btrim(b.brief) = '')::int AS "noBrief",
             count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM brand_guidelines g WHERE g.brand_id = b.id AND (g.pdf IS NOT NULL OR g.job_status = 'working')))::int AS "noGuidelines"
      FROM brands b WHERE b.status = 'active'`);
    return { brands: rows.map(toBrand), counts, attention };
  }
  const rows = await q(`${brandSelect} WHERE b.status = 'active' AND EXISTS (SELECT 1 FROM brand_members m WHERE m.brand_id = b.id AND m.user_id = $1) ORDER BY lower(b.name)`, [user.id]);
  return { brands: rows.map(toBrand) };
}

/** One brand, or 404 if it doesn't exist OR this person may not see it (members can't tell the difference). */
export async function getBrand(user, id) {
  const brandId = Number(id);
  if (!Number.isInteger(brandId) || brandId <= 0) throw new HttpError(404, 'Brand not found.');
  const r = isAdmin(user)
    ? await one(`${brandSelect} WHERE b.id = $1`, [brandId])
    : await one(`${brandSelect} WHERE b.id = $1 AND b.status = 'active' AND EXISTS (SELECT 1 FROM brand_members m WHERE m.brand_id = b.id AND m.user_id = $2)`, [brandId, user.id]);
  if (!r) throw new HttpError(404, 'Brand not found.');
  return toBrand(r);
}

// ---------- writes (admin only: the routes check, and so do these) ----------
const requireAdmin = (user) => {
  if (!isAdmin(user)) throw new HttpError(403, 'Only admins can do this.');
};

export async function createBrand(user, input) {
  requireAdmin(user);
  const b = cleanBrandInput(input);
  const r = await one(
    `INSERT INTO brands (name, client, brief, website, status, created_by, updated_by) VALUES ($1, $2, $3, $4, $5, $6, $6) RETURNING id`,
    [b.name, b.client || '', b.brief || '', b.website || '', b.status || 'active', user.id],
  ).catch(uniqueName);
  return getBrand(user, r.id);
}

export async function updateBrand(user, id, input) {
  requireAdmin(user);
  const current = await getBrand(user, id);
  const b = cleanBrandInput(input, { partial: true });
  const next = { ...current, ...b };
  await q(
    `UPDATE brands SET name = $2, client = $3, brief = $4, status = $5, updated_by = $6, updated_at = now(), website = $7,
       brief_source = CASE WHEN brief <> $4 THEN 'manual' ELSE brief_source END,
       status_changed_at = CASE WHEN status <> $5 THEN now() ELSE status_changed_at END
     WHERE id = $1`,
    [current.id, next.name, next.client, next.brief, next.status, user.id, next.website || ''],
  ).catch(uniqueName);
  return getBrand(user, current.id);
}

export async function deleteBrand(user, id) {
  requireAdmin(user);
  const current = await getBrand(user, id);
  await q('DELETE FROM brands WHERE id = $1', [current.id]);
  return { ok: true, name: current.name };
}

const idList = (v, what) => {
  if (!Array.isArray(v) || v.length > 500) throw new HttpError(400, `Send a list of ${what}.`);
  const ids = [...new Set(v.map(Number))];
  if (ids.some((n) => !Number.isInteger(n) || n <= 0)) throw new HttpError(400, `Send a list of ${what}.`);
  return ids;
};

// Replace the set of brands one person is assigned to (Team view). Brands not in the list are unassigned.
export async function setUserBrands(admin, userId, brandIds) {
  requireAdmin(admin);
  const uid = Number(userId);
  const ids = idList(brandIds, 'brand ids');
  const target = await one('SELECT id, active FROM users WHERE id = $1', [uid]);
  if (!target?.active) throw new HttpError(404, 'That person is not on the Copy Desk allowlist.');
  if (ids.length) {
    const found = await q('SELECT id FROM brands WHERE id = ANY($1::int[])', [ids]);
    if (found.length !== ids.length) throw new HttpError(400, 'One of those brands no longer exists. Reload and try again.');
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM brand_members WHERE user_id = $1 AND NOT (brand_id = ANY($2::int[]))', [uid, ids]);
    await client.query(
      'INSERT INTO brand_members (brand_id, user_id, assigned_by) SELECT unnest($2::int[]), $1, $3 ON CONFLICT DO NOTHING',
      [uid, ids, admin.id],
    );
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
  return (await listTeam(admin)).users.find((u) => u.id === uid);
}

// Replace the set of people assigned to one brand (brand page). Same table, the other direction.
export async function setBrandMembers(admin, brandId, userIds) {
  requireAdmin(admin);
  const brand = await getBrand(admin, brandId);
  const ids = idList(userIds, 'user ids');
  if (ids.length) {
    const found = await q('SELECT id FROM users WHERE active AND id = ANY($1::int[])', [ids]);
    if (found.length !== ids.length) throw new HttpError(400, 'One of those people is not on the Copy Desk allowlist.');
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM brand_members WHERE brand_id = $1 AND NOT (user_id = ANY($2::int[]))', [brand.id, ids]);
    await client.query(
      'INSERT INTO brand_members (brand_id, user_id, assigned_by) SELECT $1, unnest($2::int[]), $3 ON CONFLICT DO NOTHING',
      [brand.id, ids, admin.id],
    );
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
  return getBrand(admin, brand.id);
}

// ---------- team (admin) ----------
// Everyone on the allowlist with their brands. Read-only: people are added/removed in server/allowlist.js.
export async function listTeam(admin) {
  requireAdmin(admin);
  const users = await q(
    `SELECT u.id, u.name, u.email, u.designation, u.role, u.avatar_url, u.last_login_at,
            COALESCE((SELECT json_agg(json_build_object('id', b.id, 'name', b.name, 'status', b.status) ORDER BY lower(b.name))
                      FROM brand_members m JOIN brands b ON b.id = m.brand_id WHERE m.user_id = u.id), '[]'::json) AS brands
     FROM users u WHERE u.active
     ORDER BY (u.role = 'admin') DESC, lower(u.name)`,
  );
  return {
    users: users.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      designation: u.designation,
      role: u.role,
      avatarUrl: u.avatar_url,
      lastLoginAt: u.last_login_at,
      brands: u.brands,
    })),
  };
}
