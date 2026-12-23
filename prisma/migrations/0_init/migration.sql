-- Baseline: the schema Copy Desk had when it moved to Prisma. It is the 8 hand-written migrations that used to live
-- in server/db.js, unchanged and in order, so a fresh database ends up exactly like production.
-- Production already has all of this: mark it applied once with `prisma migrate resolve --applied 0_init`
-- (scripts/deploy.sh does that automatically). Never edit this file.

-- 1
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

-- 2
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

-- 3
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

-- 4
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

-- 5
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

-- 6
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

-- 7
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

-- 8
ALTER TABLE chat_messages ADD COLUMN stopped BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE audits DROP CONSTRAINT IF EXISTS audits_status_check;
ALTER TABLE audits ADD CONSTRAINT audits_status_check CHECK (status IN ('working','done','error','stopped'));
