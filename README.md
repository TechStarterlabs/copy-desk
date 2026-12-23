# TSL Copy Desk

The Starter Labs copy team's workspace. For each brand it holds the brief, the brand guidelines, an AI chat that
already knows the brand, and AI audits of the brand's website. It looks and signs in exactly like the CRO Audit tool: the same clay UI, the same Google sign-in.

- **Admins** manage: **Brands** (one table: create, edit, assign people in the row, filter by person; above it
  *Needs attention* — active brands with no one assigned, no brief or no guidelines — and *Workload*, active brands
  per member; both filter the table), **Chat**, and **Team** (people and assignments). Admins don't have audits.
- **Admins see the team's conversations:** brand page → *Chat about this brand* (or picking a brand for a new chat)
  turns the left sidebar into *Chats · {brand}*: every conversation about that brand, chat title with who held it
  below. Opening one shows the same (title, owner underneath) and is read-only: only its owner can continue, rename or
  delete it. *New chat* or leaving Chat goes back to the admin's own chats. Members never see each other's chats.
- **Stop.** Any running AI work can be stopped: a chat reply (the send button turns into Stop; Esc works too; what was
  already written is kept and marked "You stopped this reply here", or, if nothing was written yet, nothing is saved
  and the message goes back in the box), a guideline job (brand page or the Brands list; the brand keeps what it had)
  and an audit (its owner; results finished so far are kept, status *Stopped*). Stopping cancels the AI request
  itself, closes the website reader and starts no further AI calls. A request that had already reached the AI may
  still be billed for what it produced, so its budget reservation is kept.
- **Members** work inside one brand, picked in the **top bar** (only their Active, assigned brands, searchable by brand
  or client once there are more than 4; ⌘K / Ctrl+K opens it; ⓘ shows its brief and guidelines). The sidebar has **Chat** (with the chat history of that brand only), **Audit checklist** and
  **Team** (who's on that brand). Switching brand switches all of it; opening a chat of another brand switches the
  top bar to that brand. The choice is remembered per person on the device.
- **Chat.** Each chat is about one brand. Replies are written in two steps: **generate** (system prompt plus the
  brand's brief, guidelines and latest audit), then **refine** (a second pass that applies the output rules). Chats
  are private to the person who started them.
- **Audits.** Pick tasks (brand analysis, competitor analysis, content audit, hero banner review, blog topics, SEO,
  technical, performance, page speed) and press Generate. The app reads the real website and the AI writes one
  structured, text-only result per task. See [Audits](#audits).
- The old **checklist** is hidden (audits replaced it). Its tables and API are kept, so nothing was lost.

Stack: Next.js 16 (App Router, plain JavaScript), PostgreSQL through `pg` (no ORM), and OpenRouter for the model.

## Run it locally

You need Node 20.19+ (Prisma 7's minimum). Postgres comes with the project: `npm run db:local` runs one on port 5432
with nothing to install (its data is kept in `.local-db/`, not committed).

```bash
cp .env.example .env      # fill in OPENROUTER_API_KEY and GOOGLE_CLIENT_ID
npm install
npm run db:local          # terminal 1: local Postgres (leave it running)
npm run dev               # terminal 2: http://localhost:5174
```

**Work with the real data.** `npm run db:pull-prod` replaces the local database with a copy of production, read over
SSH (set `PROD_SSH=root@<vps address>` in `.env`; your SSH config supplies the key). Production is only read. Run
`npm run dev` afterwards: it applies any newer migrations to the copy.

`npm install` also generates the Prisma client, and `npm run dev` applies any pending migrations before it starts
(see [Database](#database)).

**Google sign-in on localhost.** The OAuth client used by the CRO Audit tool must list `http://localhost:5174`
under *Authorized JavaScript origins*. To add it, open Google Cloud Console → APIs & Services → Credentials, then the
client whose ID is `GOOGLE_CLIENT_ID`. Until you do, Google shows **Error 400: origin_mismatch**. The change can take
a few minutes to work.

## Who can sign in: the Team page

Admins manage people on the **Team** page: **Add person** (name, work email, designation, Admin or Member), edit, or
remove. Sign-in also requires a verified Google account on `ALLOWED_EMAIL_DOMAIN`. Removed people are signed out and
kept as inactive: their chats, ticks and assignments stay, and adding the same email again brings them back.
`tech@thestarterlabs.com` is always an admin and can't be removed; admins can't remove or demote themselves.

`src/server/auth/allowlist.js` is only the starting list: at start-up, anyone in it who isn't in the database yet is
added. Editing or deleting a line there changes nobody who already exists.

| | Admin | Member |
|---|---|---|
| Brands | All brands and statuses; create, edit, delete | Only Active brands they're assigned to |
| Team page and assignments | Yes | No |
| Audits | None (API returns 403; use View as member) | Run and read audits on their brands; delete their own |
| Chat | Own chats; can see the pre-refine draft; can **read** everyone's chats about a brand | Own chats, per selected brand |

Roles are checked on the server for every request. Anything a member may not see returns 404. Admins can switch
**View as member** (user menu) to see the app exactly as a writer does, and the server applies member rules while
it's on.

## Prompts: `prompts/`

| File | Used for | When empty |
|---|---|---|
| `prompts/system.md` | The system prompt for the generate step | The model gets a one-line framing plus the brand context |
| `prompts/output-rules.md` | The rules the refine step applies to every reply | The refine step is skipped (one model call per message) |

Both files are read fresh for every message, so editing them needs no restart. HTML comments (`<!-- … -->`) are
ignored, so the instructions at the top of each file never reach the model.

The model always receives a brand context block: the brand name, client, website, brief, the brand guidelines, a
short summary of the brand's latest audit (last 60 days), and who is asking. It also receives up to the last 40 messages of the chat. The model is set by `MODEL` in
`.env`. When output rules exist, people see only the refined reply streaming in, and admins can open
**View draft** under a reply to compare. If the refine step fails, the draft is shown instead, with a note.

Every reply is logged on the server with its cost, e.g. `[chat] name@… · Brand · generate+refine · 3.1s · $0.0004 · ₹0.04`.

## Checklist items: `server/checklist-items.js` (hidden)

The checklist is no longer shown: audit tasks replaced it. The tables, the API and this file are kept.

This file defines the predefined items every brand gets. Ticks are stored against each item's `key`, so:

- you can rename an item's label safely;
- if you change or remove a key, existing ticks on that item stop counting.

New items appear on every brand immediately.

## Brand guidelines

Each brand can have one guideline PDF (table `brand_guidelines`, stored in Postgres). The New brand form asks what the
admin already has:

- **I have nothing.** Give the website. `src/server/web/siteCrawler.js` opens it in headless Chromium (Playwright) and reads up
  to `CRAWL_MAX_PAGES` pages (default 6). It measures the colours and fonts the site really uses and finds the logo.
  `src/server/ai/guidelineWriter.js` then writes the brief and a structured guideline, and `src/server/pdf/guidelinePdf.js` prints it as
  an A4 PDF.
- **I have both.** Upload the PDF and write the brief. If the brief is left empty, the AI writes it from the PDF.
- **I have one of them.** PDF only: the AI reads it and writes the brief. Notes only: the AI turns them into a PDF.

Rules:

- **Nothing is invented.** Colours and fonts are kept only if they were measured on the site or written in the source.
  Anything the source doesn't say goes under "To confirm with the client".
- **A person's brief is never overwritten.** The AI writes the brief only when it is empty or was written by the AI
  itself. The brand page marks AI briefs with "Written by AI · check it".
- **Jobs run in the app process,** one per brand and two at a time. The brand page polls for progress. If the server
  restarts mid-job, the job is marked failed and can be retried.
- **The chatbot reads the guideline:** a summary of the AI-made guideline, or the first 12,000 characters of an
  uploaded PDF.

Uploads are limited to `GUIDELINE_MAX_PDF_MB` (default 20). Scanned PDFs with no text are accepted and viewable, but
are flagged because the chatbot can't read them.

The crawler refuses private and internal addresses, also after redirects. `ALLOW_PRIVATE_URLS=true` turns that off,
for local testing only.

**The server needs Chromium:** run `npx playwright install chromium` once after `npm ci`. On a bare Linux VPS, use
`npx playwright install --with-deps chromium`.

## Brand knowledge

Each brand can have **brand knowledge**: what the team already learned working on it (voice, language rules, key
messages, facts, approved copy, client feedback, open questions). It is markdown of up to 20,000 characters, shown on
the brand page and in the member's "About this brand", and **the chat reads it before every reply** (about 4,000
tokens, a few paise per reply). Admins edit it on the brand page.

It is usually condensed from longer **source files** (e.g. "Brand Knowledge Files" exported from the writers' past
ChatGPT or Claude chats). The full files are stored too (`brand_knowledge_sources`), readable on the brand page, but
never sent to the AI whole.

**Bulk import:** `npm run import:knowledge -- <folder> [--dry-run]` creates or updates brands from a folder holding
`manifest.json`, `out/<key>.meta.json` + `out/<key>.knowledge.md` and `raw/<source files>` (format at the top of
`scripts/import-knowledge.mjs`). It never replaces a brief a person wrote, only adds members, and is safe to re-run.
Keep the folder out of git: it is client material.

## AI costs and limits: `src/server/ai/budget.js`

Every request to the AI goes through three checks before it is sent:

- **Claude Haiku only.** If `MODEL` in .env isn't a Haiku model, every AI request is refused.
- **₹6 per request at most** (`AI_MAX_INR_PER_CALL`). The worst-case cost is worked out from the prompt size and the
  output limit; a request that could cost more is refused. A normal chat reply or guideline costs ₹0.2–0.5.
- **₹20 per day in total** (`AI_DAILY_BUDGET_INR`, India time). Each request reserves its worst case, which is then
  replaced by the real billed cost (table `ai_usage`). When the next request would pass the limit, the chat and the
  guideline jobs show "The AI is paused for today" until midnight.

Prices are Haiku 5.5's on OpenRouter: $0.10 per million input tokens and $0.50 per million output tokens
(`MODEL_PRICE_INPUT_PER_M`, `MODEL_PRICE_OUTPUT_PER_M`). Today's spend:
`SELECT sum(cost_usd) * 96 AS inr FROM ai_usage WHERE at > now() - interval '1 day';`

## Audits

Members pick audit tasks for the selected brand (**Audit checklist**) and press **Generate**. Admins have no access. The tasks live in `src/server/catalog/audit-tasks.js`;
edit that file to rename, regroup or add tasks. An audit (`src/server/services/audits.js`) runs in the background:

1. **Real data first.** The brand's website is read with headless Chromium (up to `AUDIT_MAX_PAGES`, default 6): copy,
   headings, the hero, on-page SEO facts, response headers and load timings. The technical audit also checks up to
   40 internal links. Competitor home pages are read only when the person gives them (up to 3). The page speed
   tasks call Google PageSpeed Insights.
2. **One Haiku call per task,** three at a time, then one call for the overall summary. Each result has a title,
   overview, measured facts, findings, detailed analysis, issues, recommendations, suggested improvements, sources
   and an output summary.
3. **No fabrication.** The AI gets only the evidence. Every source is checked against the pages that were really
   fetched, and anything else is dropped. A task that can't be measured, such as page speed without a PageSpeed key
   or competitors that couldn't be opened, says so and doesn't call the AI. Measured facts are computed by the server,
   not the AI.

Results are text only (no PDF). People can **Copy as text**. Everyone on the brand sees its audits; only the person
who ran an audit can delete it. Admins' chats don't get audit summaries in their context. Each person can run one audit at a time, and the server runs two at a
time.

Cost: about ₹0.2–0.3 per task plus ₹0.07 for the summary (a 3-task audit cost ₹0.83 in testing). Before starting,
the worst case of the whole audit is checked against what's left of today's ₹20 limit.

**PageSpeed Insights needs `PAGESPEED_API_KEY`** (free). Create it in Google Cloud Console → APIs & Services →
Credentials → Create API key, and enable the *PageSpeed Insights API*. Without a key, Google's shared allowance is
usually used up (HTTP 429), so the *Page speed* task reports "couldn't measure". The *Performance* audit still works
from the server's own timings.

## Database

The app talks to Postgres through **Prisma ORM** (Prisma 7 with the `pg` driver adapter). The models are in
`prisma/schema.prisma`; the client is created once in `src/server/db/prisma.js`, and every query lives in a service
under `src/server/`. The generated client (`src/generated/prisma`) is not committed: `npm install`, `npm run dev` and
`npm run build` all run `prisma generate`.

| Command | What it does |
|---|---|
| `npm run db:migrate` | Applies pending migrations (`prisma migrate deploy`). `npm run dev` and the deploy script run it for you. |
| `npm run db:migrate:create -- --name what_changed` | After editing `schema.prisma`, writes a new migration in `prisma/migrations/` and applies it locally. |
| `npm run db:studio` | Opens Prisma Studio to browse the local data. |

Rules:

- **Never edit a migration that has been deployed.** Change `schema.prisma`, then create a new migration and commit it.
- **`0_init` is the old hand-written schema**, copied verbatim from the plain-SQL migrations the app used before Prisma.
  It keeps the CHECK constraints and the case-insensitive unique indexes (brand names, custom checklist labels),
  which Prisma's schema language can't express; Prisma leaves them alone.
- **Existing databases are baselined automatically.** `scripts/db-migrate.mjs` notices a database that was set up by the
  old migrations (it has `schema_migrations` at version 8 and no `_prisma_migrations`), marks `0_init` as already
  applied without running it, then applies the rest. `1_drop_legacy_schema_migrations` removes the old version table.
  No data is touched.
- At start-up (`src/instrumentation.js` → `src/server/startup.js`) the app only tidies up (expired sessions, jobs
  interrupted by a restart) and adds anyone from allowlist.js who is missing. If the tables are missing it says to run `npm run db:migrate`.

## Tests: `npm run check`

`npm run check` runs about 100 end-to-end API checks against the running dev server:

- auth, CSRF and roles;
- brands, assignments and view-as-member;
- checklist rules (hidden in the UI, API kept);
- audits: roles, validation, CSRF and the budget gate (and with `--ai`, one real SEO audit);
- chat privacy and access, and real streamed replies including the refine step;
- brand guidelines: roles, uploads, viewing and downloading, plus one real notes → PDF job.

It signs in by creating short-lived sessions directly in the **local** database, and works on its own
`zz-check …` brands. Afterwards it puts back any assignments it changed and deletes everything it created. It refuses
to run against a non-local database or with `NODE_ENV=production`.

By default it skips the checks that call the AI, so it costs nothing. `npm run check -- --ai` also runs a few real
replies and one guideline job (about ₹1, which counts toward the daily limit).

## Production: automation.thestarterlabs.com/copy-desk

Live on the Hostinger VPS next to the CRO Audit tool, deployed the same way.

| | |
|---|---|
| URL | https://automation.thestarterlabs.com/copy-desk/ |
| Code on the server | `/var/www/apps/copy-desk` (git checkout of `main`) |
| App | PM2 `copy-desk`, `127.0.0.1:3016` (`/var/www/apps/PORTS.txt`) |
| Database | Docker `copy-desk-db` (Postgres 18), `127.0.0.1:5444`, password in the server's `.env.db` |
| Nginx | `/etc/nginx/automation.d/copy-desk.conf`, inside the `automation` server block |
| Access | the app's own Google sign-in, people managed on the Team page; no Nginx password |

**Auto-deploy.** Every push to `main` runs `.github/workflows/deploy.yml`, which SSHes into the VPS and runs
`scripts/deploy.sh`: fetch `main`, start the database container, `npm ci` (which generates the Prisma client),
`npm run db:migrate`, install Chromium, `npm run build`
(with `BASE_PATH=/copy-desk`), `pm2 reload copy-desk`. The job needs the repository secrets `VPS_HOST`, `VPS_USER`
and `VPS_SSH_KEY`; until they are set it skips. Run a deploy by hand on the server with
`bash /var/www/apps/copy-desk/scripts/deploy.sh`.

**Server settings** live in `/var/www/apps/copy-desk/.env` (never committed): `NODE_ENV=production`, `PORT=3016`,
`BASE_PATH=/copy-desk`, `DATABASE_URL`, and the keys from `.env.example`. After changing a key, run the deploy script
(or `pm2 reload copy-desk --update-env`; `BASE_PATH` changes need a rebuild).

`https://automation.thestarterlabs.com` is already an authorized origin for the Google client this app shares with the
CRO Audit tool, and it covers `/copy-desk` too. In production, session cookies are `Secure` and scoped to `/copy-desk`.

Logs: `pm2 logs copy-desk`.

## Layout

```
prisma/
  schema.prisma           the data model (Prisma)
  migrations/             SQL migrations, applied in order (never edit a deployed one)
prisma.config.js          Prisma CLI settings (schema, migrations, DATABASE_URL)
src/
  app/                    Next.js pages and API routes (app/api/**/route.js), global CSS
  components/
    ui/                   the shared UI kit: Button, Badge, Banner, Card, Field, TextInput, Segmented, Modal,
                          Select, Avatar, Toast… Import from '@/components/ui'.
    layout/               app shell, sidebar, sign-in, user menu, the Root provider
    brands/ chat/ audits/ checklist/ member/ team/
                          feature components, built from ui/
  lib/                    browser helpers: api.js (fetch + CSRF header), format.js, markdown.jsx, cx.js
  server/
    db/                   prisma.js (the client), bootstrap.js (start-up tidy-up, allowlist seed), errors.js
    auth/                 session.js, google.js (sign-in), roles.js, pageUser.js, allowlist.js
    http/                 route.js (API route wrapper: auth, CSRF, errors), errors.js (HttpError)
    services/             brands, team, knowledge, chats, audits, guidelines, checklist (hidden): all database access
    ai/                   llm.js (OpenRouter), budget.js, prompts.js, guidelineWriter.js
    web/                  siteCrawler.js (Playwright), pagespeed.js, urlSafety.js
    pdf/                  guidelinePdf.js
    catalog/              audit-tasks.js, checklist-items.js
    utils/                ids.js, stop.js
    config.js, startup.js
  instrumentation.js      runs server/startup.js once per Node process
  generated/prisma/       the generated Prisma client (not committed)
prompts/                  system.md, output-rules.md
scripts/                  check.mjs (the API test pass), db-migrate.mjs, deploy.sh, local-db.mjs, db-pull-prod.mjs,
                          import-knowledge.mjs
public/                   brand assets
```
