// npm run import:knowledge -- <folder> [--dry-run]
// Creates or updates brands from a knowledge folder: brief, website, condensed knowledge, the full source files, and the
// writers who worked on each brand (assigned as members). Safe to run again: it updates what is there.
//
// The folder (kept OUT of git: it is client material) holds:
//   manifest.json                [{ key, sources: [{ file, title, author, url }], members: ["First Last", …] }, …]
//   out/<key>.meta.json          { name, client, website, brief }
//   out/<key>.knowledge.md       the condensed knowledge (what the chat AI reads)
//   raw/<file>                   each full source file listed in the manifest
//
// Rules: a brief a person has written is never replaced (only an empty or AI-written one); the knowledge is replaced;
// a source file with the same title is replaced; members are only added, never removed. Runs in one transaction.
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

const dir = process.argv[2];
const dryRun = process.argv.includes('--dry-run');
if (!dir || !fs.existsSync(path.join(dir, 'manifest.json'))) throw new Error('Usage: npm run import:knowledge -- <folder with manifest.json> [--dry-run]');

const KNOWLEDGE_MAX = 20000;
const BRIEF_MAX = 4000;
const read = (...p) => fs.readFileSync(path.join(dir, ...p), 'utf8').replace(/\r\n/g, '\n').trim();
const manifest = JSON.parse(read('manifest.json'));

// Validate everything before touching the database.
const brands = manifest.map((m) => {
  const meta = JSON.parse(read('out', `${m.key}.meta.json`));
  const knowledge = read('out', `${m.key}.knowledge.md`);
  if (!meta.name?.trim()) throw new Error(`${m.key}: meta.json has no name`);
  if (knowledge.length > KNOWLEDGE_MAX) throw new Error(`${m.key}: knowledge is ${knowledge.length} characters (max ${KNOWLEDGE_MAX})`);
  if ((meta.brief || '').length > BRIEF_MAX) throw new Error(`${m.key}: brief is ${meta.brief.length} characters (max ${BRIEF_MAX})`);
  const sources = (m.sources || []).map((s) => ({ ...s, content: read('raw', s.file) }));
  return { ...m, meta, knowledge, sources };
});

const db = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined });
await db.connect();
try {
  await db.query('BEGIN');
  const users = (await db.query('SELECT id, name FROM users WHERE active')).rows;
  const findUser = (name) => {
    const n = name.trim().toLowerCase();
    const hits = users.filter((u) => u.name.toLowerCase() === n || u.name.toLowerCase().startsWith(`${n} `));
    return hits.length === 1 ? hits[0] : null;
  };
  const { rows: [admin] } = await db.query("SELECT id FROM users WHERE role = 'admin' AND active ORDER BY (email = 'tech@thestarterlabs.com') DESC, id LIMIT 1");

  for (const b of brands) {
    const { name, client = '', website = '', brief = '' } = b.meta;
    let { rows: [row] } = await db.query('SELECT id, brief, brief_source FROM brands WHERE lower(name) = lower($1)', [name.trim()]);
    let action;
    if (!row) {
      ({ rows: [row] } = await db.query(
        `INSERT INTO brands (name, client, website, brief, brief_source, created_by, updated_by) VALUES ($1, $2, $3, $4, 'manual', $5, $5) RETURNING id`,
        [name.trim(), client.trim(), website.trim(), brief.trim(), admin?.id ?? null],
      ));
      action = 'created';
    } else {
      const keepBrief = row.brief.trim() && row.brief_source !== 'ai';
      await db.query(
        `UPDATE brands SET client = CASE WHEN client = '' THEN $2 ELSE client END, website = CASE WHEN website = '' THEN $3 ELSE website END,
                brief = CASE WHEN $5 THEN brief ELSE $4 END, brief_source = CASE WHEN $5 THEN brief_source ELSE 'manual' END,
                updated_at = now(), updated_by = $6 WHERE id = $1`,
        [row.id, client.trim(), website.trim(), brief.trim(), !!keepBrief, admin?.id ?? null],
      );
      action = keepBrief ? 'updated (kept its brief)' : 'updated';
    }
    await db.query('UPDATE brands SET knowledge = $2, knowledge_updated_at = now() WHERE id = $1', [row.id, b.knowledge]);
    for (const s of b.sources) {
      await db.query('DELETE FROM brand_knowledge_sources WHERE brand_id = $1 AND title = $2', [row.id, s.title]);
      await db.query('INSERT INTO brand_knowledge_sources (brand_id, title, author, source_url, content) VALUES ($1, $2, $3, $4, $5)', [row.id, s.title, s.author || '', s.url || '', s.content]);
    }
    const assigned = [];
    const unknown = [];
    for (const person of b.members || []) {
      const u = findUser(person);
      if (!u) {
        unknown.push(person);
        continue;
      }
      await db.query('INSERT INTO brand_members (brand_id, user_id, assigned_by) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [row.id, u.id, admin?.id ?? null]);
      assigned.push(u.name);
    }
    console.log(`${name}: ${action} · knowledge ${b.knowledge.length.toLocaleString('en-IN')} chars · ${b.sources.length} source file(s) · members: ${assigned.join(', ') || 'none'}${unknown.length ? ` · NOT FOUND: ${unknown.join(', ')}` : ''}`);
  }
  await db.query(dryRun ? 'ROLLBACK' : 'COMMIT');
  console.log(dryRun ? '\nDry run: nothing was saved.' : `\nSaved ${brands.length} brands.`);
} catch (e) {
  await db.query('ROLLBACK').catch(() => {});
  throw e;
} finally {
  await db.end();
}
