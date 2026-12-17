// PostgreSQL storage (plain `pg`, same pattern as the CRO Audit tool's server/db.js).
// Connection: DATABASE_URL (e.g. postgres://localhost:5432/tsl_copy). Schema changes are applied automatically on
// start-up, in order, and recorded in schema_migrations. Then the allowlist (server/allowlist.js) is synced into users.
import pg from 'pg';
import { config } from './config.js';
import { normalizedAllowlist } from './allowlist.js';

// One pool per server process. In `next dev` modules are re-evaluated on every edit, so the pool lives on globalThis.
const g = globalThis;
export const pool =
  g.__copyDeskPool ||
  (g.__copyDeskPool = new pg.Pool({
    connectionString: config.databaseUrl,
    max: 10,
    idleTimeoutMillis: 30000,
    ssl: config.databaseSsl ? { rejectUnauthorized: false } : undefined,
  }));
if (!g.__copyDeskPoolListener) {
  g.__copyDeskPoolListener = true;
  pool.on('error', (e) => console.error('[db] idle connection error', e.message));
}

export const q = async (sql, params) => (await pool.query(sql, params)).rows;
export const one = async (sql, params) => (await q(sql, params))[0] || null;

// Append only: never edit a migration that has shipped, add a new one.
const MIGRATIONS = [
  `
  CREATE TABLE users (
    id            SERIAL PRIMARY KEY,
    email         TEXT NOT NULL UNIQUE,              -- always lower-case; comes from server/allowlist.js
    name          TEXT NOT NULL,
    designation   TEXT NOT NULL DEFAULT '',
    role          TEXT NOT NULL CHECK (role IN ('admin','member')),
    active        BOOLEAN NOT NULL DEFAULT true,     -- false = removed from the allowlist (data kept, can't sign in)
    google_sub    TEXT UNIQUE,                       -- Google account id, set on first sign-in
    avatar_url    TEXT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_login_at TIMESTAMPTZ
  );
  CREATE TABLE sessions (
    token_hash     TEXT PRIMARY KEY,                 -- SHA-256 of the cookie value
    user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    view_as_member BOOLEAN NOT NULL DEFAULT false,   -- admin testing the member experience (enforced server-side)
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at     TIMESTAMPTZ NOT NULL,
    user_agent     TEXT
  );
  CREATE INDEX sessions_user ON sessions(user_id);
  `,
  // 2 — brands and who is assigned to them
  `
  CREATE TABLE brands (
    id                SERIAL PRIMARY KEY,
    name              TEXT NOT NULL,
    client            TEXT NOT NULL DEFAULT '',
    brief             TEXT NOT NULL DEFAULT '',
    status            TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','fulfilled','rejected')),
    created_by        INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_by        INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    status_changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE UNIQUE INDEX brands_name_unique ON brands (lower(name));
  CREATE TABLE brand_members (
    brand_id    INTEGER NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    assigned_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (brand_id, user_id)
  );
  CREATE INDEX brand_members_user ON brand_members(user_id);
  `,
  // 3 — per-brand checklist: custom items, and who ticked what (predefined items live in server/checklist-items.js)
  `
  CREATE TABLE checklist_custom_items (
    id         SERIAL PRIMARY KEY,
    brand_id   INTEGER NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
    label      TEXT NOT NULL,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE UNIQUE INDEX checklist_custom_label ON checklist_custom_items (brand_id, lower(label));
  CREATE TABLE checklist_ticks (
    brand_id INTEGER NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
    item_key TEXT NOT NULL,                          -- 'p:<key>' predefined or 'c:<custom item id>'
    done_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
    done_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (brand_id, item_key)
  );
  `,
  // 4 — brand-scoped chats. A chat belongs to one person and one brand. Assistant messages keep the generate-step
  //     draft when the refine step rewrote it, the model used and the billed cost.
  `
  CREATE TABLE chats (
    id         SERIAL PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    brand_id   INTEGER NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
    title      TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX chats_user ON chats (user_id, updated_at DESC);
  CREATE INDEX chats_brand ON chats (brand_id);
  CREATE TABLE chat_messages (
    id         SERIAL PRIMARY KEY,
    chat_id    INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
    role       TEXT NOT NULL CHECK (role IN ('user','assistant')),
    content    TEXT NOT NULL,
    draft      TEXT,                                 -- generate-step output, when the refine step rewrote it
    refined    BOOLEAN NOT NULL DEFAULT false,       -- the output rules were applied
    truncated  BOOLEAN NOT NULL DEFAULT false,       -- the reply hit the output-token limit
    model      TEXT,
    cost_usd   NUMERIC(12,6),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX chat_messages_chat ON chat_messages (chat_id, id);
  `,
  // 5 — brand guidelines: one per brand. The PDF lives in Postgres (uploaded, or generated by the AI from the brand's
  //     website / brief). An AI job's progress is tracked here too. brief_source tells an AI-written brief (safe to
  //     rewrite) from one a person wrote (never overwritten by the AI).
  `
  ALTER TABLE brands ADD COLUMN brief_source TEXT NOT NULL DEFAULT 'manual' CHECK (brief_source IN ('manual','ai'));
  CREATE TABLE brand_guidelines (
    brand_id      INTEGER PRIMARY KEY REFERENCES brands(id) ON DELETE CASCADE,
    pdf           BYTEA,
    pdf_name      TEXT,
    pdf_size      INTEGER,
    pdf_origin    TEXT CHECK (pdf_origin IN ('upload','website','brief')),  -- uploaded, or generated from…
    pdf_text      TEXT,                                -- text read from an uploaded PDF (for the AI and the chat)
    source_url    TEXT,                                -- website the guideline was generated from
    data          JSONB,                               -- structured guideline written by the AI
    job_status    TEXT NOT NULL DEFAULT 'idle' CHECK (job_status IN ('idle','working','error')),
    job_kind      TEXT,                                -- website | pdf | brief
    job_stage     TEXT,
    job_error     TEXT,
    job_started_at TIMESTAMPTZ,
    cost_usd      NUMERIC(12,6),
    updated_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  `,
  // 6 — every request to the AI, with its cost, for the daily spending limit (server/aiBudget.js).
  //     A row starts as a worst-case reservation (estimated) and is replaced by the billed cost when the request ends.
  `
  CREATE TABLE ai_usage (
    id            BIGSERIAL PRIMARY KEY,
    at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    label         TEXT,
    model         TEXT,
    cost_usd      NUMERIC(12,6) NOT NULL DEFAULT 0,
    estimated     BOOLEAN NOT NULL DEFAULT false,
    input_tokens  INTEGER,
    output_tokens INTEGER
  );
  CREATE INDEX ai_usage_at ON ai_usage(at);
  `,
  // 7 — audits: a person picks audit tasks for a brand, the AI runs them on real data (website, PageSpeed) and the
  //     results are kept (text only). Brands get a website field (used by the audits; prefilled from guidelines).
  `
  ALTER TABLE brands ADD COLUMN website TEXT NOT NULL DEFAULT '';
  UPDATE brands b SET website = g.source_url FROM brand_guidelines g WHERE g.brand_id = b.id AND g.source_url IS NOT NULL;
  CREATE TABLE audits (
    id           SERIAL PRIMARY KEY,
    brand_id     INTEGER NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
    user_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
    tasks        TEXT[] NOT NULL,
    url          TEXT,
    competitors  TEXT[] NOT NULL DEFAULT '{}',
    status       TEXT NOT NULL DEFAULT 'working' CHECK (status IN ('working','done','error')),
    stage        TEXT,
    results      JSONB NOT NULL DEFAULT '[]',
    summary      JSONB,
    error        TEXT,
    cost_usd     NUMERIC(12,6),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at  TIMESTAMPTZ
  );
  CREATE INDEX audits_brand ON audits(brand_id, created_at DESC);
  `,
  // 8. Stopping AI work: a stopped audit keeps the results finished so far; a stopped chat reply keeps what was
  //    written so far, marked as stopped.
  `
  ALTER TABLE chat_messages ADD COLUMN stopped BOOLEAN NOT NULL DEFAULT false;
  ALTER TABLE audits DROP CONSTRAINT IF EXISTS audits_status_check;
  ALTER TABLE audits ADD CONSTRAINT audits_status_check CHECK (status IN ('working','done','error','stopped'));
  `,
];

async function migrate() {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock(727101)'); // one migrator at a time
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
    const { rows } = await client.query('SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations');
    for (let v = rows[0].v; v < MIGRATIONS.length; v++) {
      await client.query('BEGIN');
      try {
        await client.query(MIGRATIONS[v]);
        await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [v + 1]);
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      }
    }
    await client.query('DELETE FROM sessions WHERE expires_at < now()');
    // A guideline job that was running when the server stopped can never finish.
    await client.query(`UPDATE brand_guidelines SET job_status = 'error', job_error = 'The server restarted while this was running. Please try again.' WHERE job_status = 'working'`);
    await client.query(`UPDATE audits SET status = 'error', error = 'The server restarted while this audit was running. Please run it again.', finished_at = now() WHERE status = 'working'`);
  } finally {
    await client.query('SELECT pg_advisory_unlock(727101)').catch(() => {});
    client.release();
  }
}

// Makes the users table match server/allowlist.js: adds new people, updates names/designations/roles, and
// deactivates (and signs out) anyone no longer listed. Their data stays.
export async function syncAllowlist() {
  const list = normalizedAllowlist();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const p of list) {
      await client.query(
        `INSERT INTO users (email, name, designation, role, active) VALUES ($1, $2, $3, $4, true)
         ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, designation = EXCLUDED.designation, role = EXCLUDED.role, active = true`,
        [p.email, p.name, p.designation, p.role],
      );
    }
    const removed = await client.query('UPDATE users SET active = false WHERE active AND NOT (email = ANY($1::text[])) RETURNING email', [list.map((p) => p.email)]);
    await client.query('DELETE FROM sessions s USING users u WHERE u.id = s.user_id AND NOT u.active');
    await client.query('COMMIT');
    return { listed: list.length, admins: list.filter((p) => p.role === 'admin').length, deactivated: removed.rows.map((r) => r.email) };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

// Runs once per server process (instrumentation.js calls it at start-up; route handlers await the same promise).
export function ready() {
  if (!g.__copyDeskReady) {
    g.__copyDeskReady = (async () => {
      await migrate();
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

// ---------- users ----------
const userCols = 'id, email, name, designation, role, active, avatar_url, google_sub, created_at, last_login_at';
export const users = {
  byEmail: (email) => one(`SELECT ${userCols} FROM users WHERE email = $1`, [String(email).toLowerCase()]),
  byId: (id) => one(`SELECT ${userCols} FROM users WHERE id = $1`, [id]),
  // Refresh the Google account link and photo on every sign-in. The name stays the one from the allowlist.
  linkGoogle: async (id, { googleSub, avatarUrl }) => {
    await q('UPDATE users SET google_sub = NULL WHERE google_sub = $2 AND id <> $1', [id, googleSub]); // account moved to a new address
    return one(`UPDATE users SET google_sub = $2, avatar_url = $3 WHERE id = $1 RETURNING ${userCols}`, [id, googleSub, avatarUrl]);
  },
  touchLogin: (id) => q('UPDATE users SET last_login_at = now() WHERE id = $1', [id]),
};

// ---------- sessions ----------
export const sessions = {
  create: ({ tokenHash, userId, expiresAt, userAgent }) =>
    q('INSERT INTO sessions (token_hash, user_id, expires_at, user_agent) VALUES ($1, $2, $3, $4)', [tokenHash, userId, expiresAt, (userAgent || '').slice(0, 300)]),
  // Only active (allowlisted) users have a valid session.
  get: (tokenHash) =>
    one(
      `SELECT s.token_hash, s.view_as_member, u.id, u.email, u.name, u.designation, u.role, u.avatar_url
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1 AND s.expires_at > now() AND u.active`,
      [tokenHash],
    ),
  setViewAsMember: (tokenHash, on) => q('UPDATE sessions SET view_as_member = $2 WHERE token_hash = $1', [tokenHash, !!on]),
  delete: (tokenHash) => q('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]),
};
