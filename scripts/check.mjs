// End-to-end API checks against a running Copy Desk (npm run dev), for LOCAL development only.
//
//   npm run check              all checks except the ones that call the AI (free)
//   npm run check -- --ai      also a few real AI replies and one guideline PDF (about ₹1, counts toward the daily limit)
//
// It signs in without Google by creating short-lived sessions straight in the local database (for tech@ and two
// members from the allowlist), creates its own brands named "zz-check …", and removes all of it at the end.
// It refuses to run against a non-local database or with NODE_ENV=production.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

const ROOT = path.resolve(import.meta.dirname, '..');
const env = Object.fromEntries(
  (fs.existsSync(path.join(ROOT, '.env')) ? fs.readFileSync(path.join(ROOT, '.env'), 'utf8') : '')
    .split('\n')
    .map((l) => /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(l))
    .filter(Boolean)
    .map((m) => [m[1], m[2]]),
);
const DATABASE_URL = process.env.DATABASE_URL || env.DATABASE_URL || 'postgres://localhost:5432/tsl_copy';
const BASE = (process.env.CHECK_URL || `http://localhost:5174${(env.BASE_PATH || '').replace(/\/+$/, '')}`).replace(/\/+$/, '');
const NO_AI = !process.argv.includes('--ai');
const PREFIX = 'zz-check ';

if (process.env.NODE_ENV === 'production') throw new Error('Refusing to run with NODE_ENV=production.');
const dbHost = new URL(DATABASE_URL.replace(/^postgres(ql)?:/, 'http:')).hostname;
if (!['localhost', '127.0.0.1', '::1', ''].includes(dbHost)) throw new Error(`Refusing to run against a non-local database (${dbHost}).`);
// 5444 is production's port (scripts/deploy.sh). Through an SSH tunnel it looks local, so refuse it by port too.
if (new URL(DATABASE_URL.replace(/^postgres(ql)?:/, 'http:')).port === '5444') throw new Error('Refusing to run against port 5444 (the production database, e.g. through an SSH tunnel).');

const db = new pg.Client({ connectionString: DATABASE_URL });
await db.connect();
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const minted = [];
async function session(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  await db.query("INSERT INTO sessions (token_hash, user_id, expires_at, user_agent) VALUES ($1, $2, now() + interval '30 minutes', 'copy-desk-check')", [sha(token), userId]);
  minted.push(sha(token));
  return token;
}

// ---------- tiny test runner ----------
let passed = 0;
const failed = [];
let section = '';
const ok = (name, cond, detail) => {
  if (cond) passed++;
  else failed.push(`${section} › ${name}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 300)}` : ''}`);
  process.stdout.write(cond ? '.' : 'F');
};
const head = (s) => {
  section = s;
  process.stdout.write(`\n${s.padEnd(22)} `);
};

function client(token) {
  const call = async (method, url, body, { csrf = true, raw = false } = {}) => {
    const res = await fetch(`${BASE}${url}`, {
      method,
      headers: {
        ...(token ? { cookie: `tsl_copy_session=${token}` } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(csrf && method !== 'GET' ? { 'x-requested-with': 'tsl-copy' } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (raw) return res;
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {}
    return { status: res.status, json, text };
  };
  return {
    get: (u, o) => call('GET', u, undefined, o),
    post: (u, b, o) => call('POST', u, b ?? {}, o),
    patch: (u, b, o) => call('PATCH', u, b ?? {}, o),
    put: (u, b, o) => call('PUT', u, b ?? {}, o),
    del: (u, b, o) => call('DELETE', u, b, o),
    raw: call,
  };
}

// The checks change the test members' assignments; their real assignments are saved first and put back at the end.
let savedAssignments = null;
const cleanup = async () => {
  await db.query('DELETE FROM brands WHERE name LIKE $1', [`${PREFIX}%`]);
  if (savedAssignments) {
    await db.query('DELETE FROM brand_members WHERE user_id = ANY($1::int[])', [savedAssignments.userIds]);
    for (const r of savedAssignments.rows)
      await db.query('INSERT INTO brand_members (brand_id, user_id, assigned_by, assigned_at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING', [r.brand_id, r.user_id, r.assigned_by, r.assigned_at]);
  }
  await db.query("DELETE FROM sessions WHERE token_hash = ANY($1) OR user_agent = 'copy-desk-check'", [minted]);
};

try {
  await cleanup();
  const health = await fetch(`${BASE}/api/health`).then((r) => r.json()).catch(() => null);
  if (!health?.ok) throw new Error(`Copy Desk is not answering at ${BASE}. Start it with npm run dev.`);

  const { rows: people } = await db.query("SELECT id, email, name, role FROM users WHERE active ORDER BY (email LIKE 'tech@%') DESC, role, id");
  const adminRow = people.find((p) => p.role === 'admin');
  const [m1Row, m2Row] = people.filter((p) => p.role === 'member');
  if (!adminRow || !m2Row) throw new Error('Need at least one admin and two members on the allowlist.');
  const userIds = [adminRow.id, m1Row.id, m2Row.id];
  savedAssignments = { userIds, rows: (await db.query('SELECT brand_id, user_id, assigned_by, assigned_at FROM brand_members WHERE user_id = ANY($1::int[])', [userIds])).rows };
  const anon = client(null);
  const admin = client(await session(adminRow.id));
  const m1 = client(await session(m1Row.id));
  const m2 = client(await session(m2Row.id));

  // ---------- auth & roles ----------
  head('auth');
  ok('no session → 401', (await anon.get('/api/brands')).status === 401);
  ok('me (signed out) → user null', (await anon.get('/api/auth/me')).json?.user === null);
  const meA = (await admin.get('/api/auth/me')).json?.user;
  ok('me (admin)', meA?.role === 'admin' && meA.effectiveRole === 'admin' && !('tokenHash' in meA), meA);
  ok('me (member)', (await m1.get('/api/auth/me')).json?.user?.effectiveRole === 'member');
  ok('POST without CSRF header → 403', (await admin.post('/api/brands', { name: `${PREFIX}x` }, { csrf: false })).status === 403);
  ok('member cannot view as member', (await m1.post('/api/auth/view-as', { member: true })).status === 403);

  // ---------- brands (phase 2) ----------
  head('brands');
  const mk = async (name, extra = {}) => (await admin.post('/api/brands', { name: `${PREFIX}${name}`, client: 'Check Co', brief: `Brief for ${name}.`, ...extra })).json?.brand;
  const A = await mk('Alpha', { brief: 'Warm, witty voice for Gen Z snackers. Key message: real fruit, no junk. Avoid the word "healthy".' });
  const B = await mk('Bravo');
  const C = await mk('Closed', { status: 'fulfilled' });
  ok('admin creates brands', A?.id && B?.id && C?.status === 'fulfilled', { A, C });
  ok('member cannot create', (await m1.post('/api/brands', { name: `${PREFIX}nope` })).status === 403);
  ok('duplicate name → 409 field error', (await admin.post('/api/brands', { name: `${PREFIX}alpha` })).json?.field === 'name');
  ok('empty name → 400', (await admin.post('/api/brands', { name: '  ' })).status === 400);
  ok('bad status → 400', (await admin.post('/api/brands', { name: `${PREFIX}s`, status: 'done' })).status === 400);
  ok('assign members to Alpha', (await admin.put(`/api/brands/${A.id}/members`, { userIds: [m1Row.id] })).json?.brand?.members?.length === 1);
  ok('assign brands from team side', (await admin.put(`/api/team/${m1Row.id}/brands`, { brandIds: [A.id, C.id] })).json?.user?.brands?.length === 2);
  const m1List = (await m1.get('/api/brands')).json?.brands?.map((b) => b.name) || [];
  ok('member sees only assigned Active brands', m1List.includes(A.name) && !m1List.includes(B.name) && !m1List.includes(C.name), m1List);
  ok('member: unassigned brand → 404', (await m1.get(`/api/brands/${B.id}`)).status === 404);
  ok('member: assigned closed brand → 404', (await m1.get(`/api/brands/${C.id}`)).status === 404);
  ok('member cannot open team', (await m1.get('/api/team')).status === 403);
  const listAll = (await admin.get('/api/brands?status=all')).json;
  ok('admin list has counts', listAll?.counts?.fulfilled >= 1, listAll?.counts);
  ok('admin list has the needs-attention counts', ['unassigned', 'noBrief', 'noGuidelines'].every((k) => Number.isInteger(listAll?.attention?.[k])), listAll?.attention);
  ok('view-as-member on', (await admin.post('/api/auth/view-as', { member: true })).json?.user?.effectiveRole === 'member');
  ok('…then admin API refused', (await admin.post('/api/brands', { name: `${PREFIX}vam` })).status === 403);
  ok('…and unassigned brand hidden', (await admin.get(`/api/brands/${B.id}`)).status === 404);
  ok('view-as-member off', (await admin.post('/api/auth/view-as', { member: false })).json?.user?.effectiveRole === 'admin');

  // ---------- checklist (phase 3) ----------
  head('checklist');
  const cl = (await m1.get(`/api/brands/${A.id}/checklist`)).json?.checklist;
  ok('member reads checklist of assigned brand', cl?.total === 5 && cl.done === 0 && cl.items.every((i) => !i.custom), cl);
  ok('member: unassigned brand checklist → 404', (await m1.get(`/api/brands/${B.id}/checklist`)).status === 404);
  ok('member: closed brand checklist → 404', (await m1.get(`/api/brands/${C.id}/checklist`)).status === 404);
  const k0 = cl.items[0].key;
  const t1 = (await m1.patch(`/api/brands/${A.id}/checklist`, { key: k0, done: true })).json?.checklist;
  const ticked = t1?.items.find((i) => i.key === k0);
  ok('tick records who and when', ticked?.done?.by?.id === m1Row.id && !!ticked.done.at && t1.done === 1, ticked);
  const t2 = (await admin.patch(`/api/brands/${A.id}/checklist`, { key: k0, done: true })).json?.checklist;
  ok('re-ticking keeps the original who', t2?.items.find((i) => i.key === k0)?.done?.by?.id === m1Row.id);
  ok('unknown key → 404', (await m1.patch(`/api/brands/${A.id}/checklist`, { key: 'p:nope', done: true })).status === 404);
  ok('done must be boolean', (await m1.patch(`/api/brands/${A.id}/checklist`, { key: k0, done: 'yes' })).status === 400);
  const add1 = await m1.post(`/api/brands/${A.id}/checklist`, { label: '  Tagline   options  ' });
  const custom = add1.json?.checklist?.items.find((i) => i.custom);
  ok('member adds custom item (whitespace tidied)', custom?.label === 'Tagline options' && custom.addedBy?.id === m1Row.id && custom.canDelete, custom);
  ok('total grows', add1.json?.checklist?.total === 6);
  ok('duplicate custom label → 409', (await admin.post(`/api/brands/${A.id}/checklist`, { label: 'tagline OPTIONS' })).status === 409);
  ok('custom label equal to predefined → 409', (await m1.post(`/api/brands/${A.id}/checklist`, { label: 'banner image' })).status === 409);
  ok('empty label → 400', (await m1.post(`/api/brands/${A.id}/checklist`, { label: ' ' })).status === 400);
  ok('long label → 400', (await m1.post(`/api/brands/${A.id}/checklist`, { label: 'x'.repeat(121) })).status === 400);
  ok('tick custom item', (await m1.patch(`/api/brands/${A.id}/checklist`, { key: custom.key, done: true })).json?.checklist?.done === 2);
  ok('custom key of another brand → 404', (await admin.patch(`/api/brands/${B.id}/checklist`, { key: custom.key, done: true })).status === 404);
  await admin.put(`/api/brands/${A.id}/members`, { userIds: [m1Row.id, m2Row.id] });
  const m2view = (await m2.get(`/api/brands/${A.id}/checklist`)).json?.checklist?.items.find((i) => i.key === custom.key);
  ok('another member sees the tick but cannot delete', m2view?.done?.by?.id === m1Row.id && m2view.canDelete === false, m2view);
  ok('…and delete is refused', (await m2.del(`/api/brands/${A.id}/checklist`, { key: custom.key })).status === 403);
  ok('predefined items cannot be deleted', (await admin.del(`/api/brands/${A.id}/checklist`, { key: k0 })).status === 400);
  ok('brand list no longer carries checklist progress (audits replaced it)', (await m1.get('/api/brands')).json?.brands?.every((b) => b.checklist === undefined));
  const afterDel = (await m1.del(`/api/brands/${A.id}/checklist`, { key: custom.key })).json?.checklist;
  ok('creator deletes custom item and its tick', afterDel?.total === 5 && afterDel.done === 1, afterDel);
  ok('untick', (await m2.patch(`/api/brands/${A.id}/checklist`, { key: k0, done: false })).json?.checklist?.done === 0);
  ok('admin ticks a closed brand', (await admin.patch(`/api/brands/${C.id}/checklist`, { key: k0, done: true })).json?.checklist?.done === 1);
  ok('checklist write needs CSRF header', (await m1.patch(`/api/brands/${A.id}/checklist`, { key: k0, done: true }, { csrf: false })).status === 403);

  // Brand deletion removes its checklist rows.
  await admin.post(`/api/brands/${B.id}/checklist`, { label: 'Temp' });
  await admin.del(`/api/brands/${B.id}`);
  const { rows: leftovers } = await db.query("SELECT (SELECT count(*) FROM checklist_custom_items WHERE brand_id = $1)::int + (SELECT count(*) FROM checklist_ticks WHERE brand_id = $1)::int AS n", [B.id]);
  ok('deleting a brand removes its checklist', leftovers[0].n === 0);

  // ---------- chat (phase 4) ----------
  head('chat');
  // Alpha: m1 + m2 assigned, active. Closed: m1 assigned but fulfilled. Delta: nobody assigned.
  const D = await mk('Delta');
  ok('member cannot start a chat on a closed brand', (await m1.post('/api/chats', { brandId: C.id })).status === 404);
  ok('member cannot start a chat on an unassigned brand', (await m1.post('/api/chats', { brandId: D.id })).status === 404);
  ok('bad brand id → 404', (await m1.post('/api/chats', { brandId: 'abc' })).status === 404);
  const chat1 = (await m1.post('/api/chats', { brandId: A.id })).json?.chat;
  ok('member starts a chat', chat1?.id && chat1.brand?.id === A.id && chat1.messages?.length === 0, chat1);
  ok('empty chats are not listed', !(await m1.get('/api/chats')).json?.chats?.some((c) => c.id === chat1.id));
  ok('other member cannot open it → 404', (await m2.get(`/api/chats/${chat1.id}`)).status === 404);
  const roChat = (await admin.get(`/api/chats/${chat1.id}`)).json?.chat;
  ok('admin opens someone else’s chat read-only, with its owner', roChat?.readOnly === true && roChat.owner?.id === m1Row.id, roChat);
  ok('…but cannot write in it', (await admin.post(`/api/chats/${chat1.id}/messages`, { content: 'hi' })).status === 404);
  ok('…or delete it', (await admin.del(`/api/chats/${chat1.id}`)).status === 404);
  ok('admin lists the brand’s conversations', (await admin.get(`/api/brands/${A.id}/chats`)).status === 200);
  ok('member cannot list the brand’s conversations', (await m1.get(`/api/brands/${A.id}/chats`)).status === 403);
  ok('other member cannot delete it → 404', (await m2.del(`/api/chats/${chat1.id}`)).status === 404);
  ok('rename', (await m1.patch(`/api/chats/${chat1.id}`, { title: '  Launch   ideas ' })).json?.chat?.title === 'Launch ideas');
  ok('empty rename → 400', (await m1.patch(`/api/chats/${chat1.id}`, { title: ' ' })).status === 400);
  ok('empty message → 400', (await m1.post(`/api/chats/${chat1.id}/messages`, { content: '   ' })).status === 400);
  ok('too-long message → 400', (await m1.post(`/api/chats/${chat1.id}/messages`, { content: 'x'.repeat(8001) })).status === 400);
  ok('send needs CSRF header', (await m1.post(`/api/chats/${chat1.id}/messages`, { content: 'hi' }, { csrf: false })).status === 403);
  ok('other member cannot send → 404', (await m2.post(`/api/chats/${chat1.id}/messages`, { content: 'hi' })).status === 404);

  // Reads the NDJSON stream of one send and returns its events.
  const send = async (c, chatId, content) => {
    const res = await c.raw('POST', `/api/chats/${chatId}/messages`, { content }, { raw: true });
    const events = [];
    if (res.ok && res.headers.get('content-type')?.includes('ndjson')) {
      for (const line of (await res.text()).split('\n')) if (line.trim()) events.push(JSON.parse(line));
    } else events.push({ type: 'http', status: res.status, body: await res.text() });
    return events;
  };

  if (NO_AI) process.stdout.write('(AI checks skipped) ');
  else {
    const ask = 'Write one short headline for this brand. Reply with the headline only.';
    const p1 = send(m1, chat1.id, ask);
    await new Promise((r) => setTimeout(r, 150));
    ok('second send while a reply is in flight → 409', (await m1.post(`/api/chats/${chat1.id}/messages`, { content: 'again' })).status === 409);
    const ev = await p1;
    const done = ev.find((e) => e.type === 'done');
    ok('reply streams: stage, deltas, done', ev[0]?.type === 'stage' && ev.some((e) => e.type === 'delta') && !!done, ev.filter((e) => e.type !== 'delta'));
    const streamed = ev.filter((e) => e.type === 'delta').map((e) => e.text).join('');
    ok('streamed text matches the saved reply', done && streamed.trim() === done.message.content.trim());
    const got = (await m1.get(`/api/chats/${chat1.id}`)).json?.chat;
    ok('both messages saved', got?.messages?.length === 2 && got.messages[0].role === 'user' && got.messages[1].role === 'assistant' && got.messages[1].content.length > 0, got?.messages);
    ok('member never sees the draft', got?.messages?.every((m) => !('draft' in m)));
    ok('chat now listed with its brand', (await m1.get(`/api/chats?brand=${A.id}`)).json?.chats?.some((c) => c.id === chat1.id && c.brand.id === A.id));
    const { rows: costRow } = await db.query("SELECT model, cost_usd FROM chat_messages WHERE chat_id = $1 AND role = 'assistant'", [chat1.id]);
    ok('model and cost recorded', !!costRow[0]?.model, costRow[0]);

    // Refine step: only when the real rules file is effectively empty, with temporary rules restored afterwards.
    const rulesPath = path.join(ROOT, 'prompts', 'output-rules.md');
    const original = fs.readFileSync(rulesPath);
    if (original.toString('utf8').replace(/<!--[\s\S]*?-->/g, '').trim()) process.stdout.write('(refine check skipped: output-rules.md has rules) ');
    else {
      try {
        fs.writeFileSync(rulesPath, original.toString('utf8') + '\n- End every reply with a new line that says exactly: — Copy Desk\n');
        const chat2 = (await admin.post('/api/chats', { brandId: A.id })).json?.chat;
        const ev2 = await send(admin, chat2.id, 'Write one short headline. Headline only.');
        const done2 = ev2.find((e) => e.type === 'done');
        ok('refine stage runs when there are rules', ev2.some((e) => e.type === 'stage' && e.stage === 'refine') && done2?.message?.refined === true, ev2.filter((e) => e.type !== 'delta'));
        ok('rules applied to the reply', /Copy Desk\s*$/.test(done2?.message?.content || ''), done2?.message?.content);
        const a2 = (await admin.get(`/api/chats/${chat2.id}`)).json?.chat?.messages?.[1];
        ok('admin sees the draft', typeof a2?.draft === 'string' && a2.draft.length > 0);
      } finally {
        fs.writeFileSync(rulesPath, original);
      }
      ok('rules file restored byte for byte', Buffer.compare(fs.readFileSync(rulesPath), original) === 0);
    }
  }

  // Losing access hides the chat; getting it back shows it again.
  await db.query("INSERT INTO chat_messages (chat_id, role, content) VALUES ($1, 'user', 'seed')", [chat1.id]);
  await admin.put(`/api/brands/${A.id}/members`, { userIds: [m2Row.id] });
  ok('unassigned member: chat hidden from list', !(await m1.get('/api/chats')).json?.chats?.some((c) => c.id === chat1.id));
  ok('…and opening it → 404', (await m1.get(`/api/chats/${chat1.id}`)).status === 404);
  ok('…and sending → 404', (await m1.post(`/api/chats/${chat1.id}/messages`, { content: 'hi' })).status === 404);
  await admin.put(`/api/brands/${A.id}/members`, { userIds: [m1Row.id, m2Row.id] });
  ok('reassigned: chat back', (await m1.get(`/api/chats/${chat1.id}`)).status === 200);
  await admin.patch(`/api/brands/${A.id}`, { status: 'fulfilled' });
  ok('brand closed: member chat → 404', (await m1.get(`/api/chats/${chat1.id}`)).status === 404);
  await admin.patch(`/api/brands/${A.id}`, { status: 'active' });
  ok('delete own chat', (await m1.del(`/api/chats/${chat1.id}`)).status === 200 && (await m1.get(`/api/chats/${chat1.id}`)).status === 404);
  const chat3 = (await m2.post('/api/chats', { brandId: A.id })).json?.chat;
  await db.query("INSERT INTO chat_messages (chat_id, role, content) VALUES ($1, 'user', 'seed')", [chat3.id]);
  await admin.del(`/api/brands/${A.id}`);
  const { rows: chatLeft } = await db.query('SELECT count(*)::int AS n FROM chats WHERE id = $1', [chat3.id]);
  ok('deleting a brand removes its chats', chatLeft[0].n === 0);

  // ---------- brand guidelines ----------
  head('guidelines');
  const G = await mk('Guide'); // m1 is not assigned to it
  const gUrl = `/api/brands/${G.id}/guideline`;
  // A small valid one-page PDF with real text, built here so the check needs no files.
  const tinyPdf = (() => {
    const text = 'Bravo brand guidelines. Tone: warm and witty. Primary colour #c8553d. Headings in Fraunces, body in Inter. '.repeat(3);
    const stream = `BT /F1 10 Tf 40 800 Td (${text.slice(0, 240)}) Tj ET`;
    const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>', `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
    let out = '%PDF-1.4\n';
    const offs = objs.map((o, i) => {
      const at = out.length;
      out += `${i + 1} 0 obj\n${o}\nendobj\n`;
      return at;
    });
    const xref = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return Buffer.from(out, 'latin1');
  })();
  const upload = (token, buf, name = 'bravo.pdf', { csrf = true } = {}) => {
    const fd = new FormData();
    fd.append('pdf', new Blob([buf], { type: 'application/pdf' }), name);
    return fetch(`${BASE}${gUrl}`, { method: 'POST', headers: { cookie: `tsl_copy_session=${token}`, ...(csrf ? { 'x-requested-with': 'tsl-copy' } : {}) }, body: fd }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) }));
  };
  const adminTok = await session(adminRow.id);
  const m1Tok = await session(m1Row.id);
  const g0 = (await admin.get(gUrl)).json?.guideline;
  ok('empty to start', g0 && !g0.hasPdf && g0.job.status === 'idle', g0);
  ok('member, not assigned → 404', (await m1.get(gUrl)).status === 404);
  ok('member cannot upload', (await upload(m1Tok, tinyPdf)).status === 403);
  ok('upload without CSRF header → 403', (await upload(adminTok, tinyPdf, 'x.pdf', { csrf: false })).status === 403);
  ok('not a PDF → 400', (await upload(adminTok, Buffer.from('hello there'), 'x.pdf')).json?.field === 'pdf');
  ok('private website → 400', (await admin.post(`${gUrl}/generate`, { kind: 'website', url: 'http://127.0.0.1:5432' })).json?.field === 'url');
  ok('bad kind → 400', (await admin.post(`${gUrl}/generate`, { kind: 'magic' })).status === 400);
  ok('PDF job before upload → 400', (await admin.post(`${gUrl}/generate`, { kind: 'pdf' })).status === 400);
  ok('member cannot start a job', (await m1.post(`${gUrl}/generate`, { kind: 'brief' })).status === 403);
  const up = await upload(adminTok, tinyPdf, 'Guide guidelines.pdf');
  ok('admin uploads a PDF', up.status === 200 && up.json?.guideline?.hasPdf && up.json.guideline.pdfOrigin === 'upload' && !up.json.guideline.scanned, up.json);
  const { rows: gtext } = await db.query('SELECT pdf_text FROM brand_guidelines WHERE brand_id = $1', [G.id]);
  ok('its text is read for the chatbot', /warm and witty/.test(gtext[0]?.pdf_text || ''), gtext[0]?.pdf_text?.slice(0, 80));
  await admin.put(`/api/brands/${G.id}/members`, { userIds: [m1Row.id] });
  ok('assigned member sees it', (await m1.get(gUrl)).json?.guideline?.hasPdf === true);
  const fileRes = await m1.raw('GET', `${gUrl}/file`, undefined, { raw: true });
  ok('file: inline PDF', fileRes.status === 200 && fileRes.headers.get('content-type') === 'application/pdf' && /^inline/.test(fileRes.headers.get('content-disposition')));
  const dlRes = await m1.raw('GET', `${gUrl}/file?download=1`, undefined, { raw: true });
  ok('file: download', dlRes.status === 200 && /^attachment; filename="Guide guidelines.pdf"/.test(dlRes.headers.get('content-disposition') || ''), dlRes.headers.get('content-disposition'));
  ok('member cannot remove', (await m1.del(gUrl)).status === 403);
  ok('admin removes it', (await admin.del(gUrl)).json?.guideline?.hasPdf === false && (await m1.raw('GET', `${gUrl}/file`, undefined, { raw: true })).status === 404);
  if (!NO_AI) {
    await admin.patch(`/api/brands/${G.id}`, { brief: 'Bravo makes oat milk for busy Mumbai commuters. Tone: upbeat, plain, a little cheeky. Colours: oat #e8dcc4 and leaf green #2f7d32. Headline font: Poppins.' });
    const st = await admin.post(`${gUrl}/generate`, { kind: 'brief' });
    ok('notes → PDF job starts', st.json?.guideline?.job?.status === 'working', st.json);
    ok('second job at once → 409', (await admin.post(`${gUrl}/generate`, { kind: 'brief' })).status === 409);
    let g = null;
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      g = (await admin.get(gUrl)).json?.guideline;
      if (g?.job?.status !== 'working') break;
    }
    ok('…and finishes with a PDF', g?.job?.status === 'idle' && g.hasPdf && g.pdfOrigin === 'brief' && g.hasData, g);
    const after = (await admin.get(`/api/brands/${G.id}`)).json?.brand;
    ok('a person’s brief is not overwritten', after?.briefSource === 'manual' && after.brief.startsWith('Bravo makes oat milk'), after?.briefSource);
    const { rows: hexes } = await db.query("SELECT data->'guideline'->'colors' AS c FROM brand_guidelines WHERE brand_id = $1", [G.id]);
    ok('colours only from the notes', (hexes[0]?.c || []).every((c) => ['#e8dcc4', '#2f7d32'].includes(c.hex)), hexes[0]?.c);
  }

  // ---------- audits (phase C) ----------
  head('audits');
  ok('website is saved normalised', (await admin.patch(`/api/brands/${G.id}`, { website: 'thestarterlabs.com' })).json?.brand?.website === 'https://thestarterlabs.com/');
  ok('bad website → 400', (await admin.patch(`/api/brands/${G.id}`, { website: 'not a site' })).json?.field === 'website');
  const aUrl = `/api/brands/${G.id}/audits`;
  const cat = (await m1.get(aUrl)).json;
  ok('assigned member: catalogue + list', cat?.catalogue?.tasks?.length === 9 && Array.isArray(cat.audits) && cat.catalogue.tasks.every((t) => !t.brief), cat?.catalogue);
  ok('unassigned member: 404', (await m2.get(aUrl)).status === 404);
  ok('admins have no audits: list → 403', (await admin.get(aUrl)).status === 403);
  ok('admins have no audits: start → 403', (await admin.post(aUrl, { tasks: ['seo-audit'] })).status === 403);
  ok('start needs CSRF header', (await m1.post(aUrl, { tasks: ['seo-audit'] }, { csrf: false })).status === 403);
  ok('no tasks → 400', (await m1.post(aUrl, { tasks: [] })).json?.field === 'tasks');
  ok('unknown task → 400', (await m1.post(aUrl, { tasks: ['x'] })).status === 400);
  ok('competitor analysis needs competitors', (await m1.post(aUrl, { tasks: ['competitor-analysis'] })).json?.field === 'competitors');
  ok('private address refused', (await m1.post(aUrl, { tasks: ['seo-audit'], url: 'http://127.0.0.1' })).status === 400);
  const { rows: fake } = await db.query("INSERT INTO ai_usage (label, model, cost_usd, estimated) VALUES ('check-fake', 'anthropic/claude-haiku-5.5', 1, false) RETURNING id");
  const gate = await m1.post(aUrl, { tasks: ['seo-audit'] });
  await db.query('DELETE FROM ai_usage WHERE id = $1', [fake[0].id]);
  ok('daily AI budget used → refused before any AI call', gate.status === 429 && gate.json?.budget === true, gate.json);
  ok('missing audit → 404', (await m1.get('/api/audits/999999999')).status === 404);
  if (!NO_AI) {
    const st = await m1.post(aUrl, { tasks: ['seo-audit', 'page-speed'] });
    ok('audit starts (202)', st.status === 202 && st.json?.audit?.status === 'working', st.json);
    let a = null;
    for (let i = 0; i < 90; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      a = (await m1.get(`/api/audits/${st.json.audit.id}`)).json?.audit;
      if (a?.status !== 'working') break;
    }
    const seo = a?.results?.find((x) => x.key === 'seo-audit');
    ok('…finishes with a full SEO result', a?.status === 'done' && seo?.status === 'done' && seo.findings.length && seo.issues.length && seo.sources.every((x) => x.url.startsWith('https://thestarterlabs.com')), a?.error || seo);
    ok('unassigned member cannot open it', (await m2.get(`/api/audits/${a.id}`)).status === 404);
    ok('another member cannot delete it', (await admin.put(`/api/brands/${G.id}/members`, { userIds: [m1Row.id, m2Row.id] })) && (await m2.del(`/api/audits/${a.id}`)).status === 403);
    ok('owner deletes it', (await m1.del(`/api/audits/${a.id}`)).json?.ok === true);
  }
} catch (e) {
  failed.push(`${section} › crashed: ${e.message}`);
} finally {
  await cleanup().catch(() => {});
  await db.end();
}

console.log(`\n\n${passed} passed, ${failed.length} failed`);
if (failed.length) {
  console.log(failed.map((f) => `  ✗ ${f}`).join('\n'));
  process.exitCode = 1;
}
