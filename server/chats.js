// Brand-scoped chats. Rules:
//  • A chat belongs to the person who started it and is about one brand. Only its owner can continue, rename or
//    delete it. Admins can also READ everyone's chats about a brand (listBrandChats, read-only getChat); members can't.
//  • Opening or continuing a chat needs access to its brand right now (getBrand applies the role rule), so a member
//    who is unassigned, or whose brand is closed, loses access to those chats; nothing is deleted.
//  • A turn runs the pipeline: generate (prompts/system.md + brand context + history) → refine (prompts/output-rules.md,
//    skipped while that file is empty). The final step is streamed to the browser. The question and the reply are
//    saved together when the reply is complete, so a failed turn leaves no half-answered question behind.
import { pool, q, one } from './db.js';
import { HttpError } from './auth.js';
import { getBrand } from './brands.js';
import { auditContext } from './audits.js';
import { config } from './config.js';
import { streamChat } from './llm.js';
import { isStopped } from './stop.js';
import { guidelineContext } from './guidelines.js';
import { brandContext, generateMessages, refineMessages } from './prompts.js';

const MESSAGE_MAX = 8000;
const HISTORY_MAX_MESSAGES = 40;
const HISTORY_MAX_CHARS = 120000;
const TITLE_MAX = 80;

const isAdmin = (user) => user?.effectiveRole === 'admin';
const chatId = (id) => {
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(404, 'Chat not found.');
  return n;
};
const titleFrom = (text) => {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > TITLE_MAX ? `${t.slice(0, TITLE_MAX - 1).trimEnd()}…` : t;
};

// Brands this person may chat about right now, as SQL. $1 = user id.
const visibleBrandSql = (user) => (isAdmin(user) ? 'TRUE' : `b.status = 'active' AND EXISTS (SELECT 1 FROM brand_members m WHERE m.brand_id = b.id AND m.user_id = $1)`);

/** This person's chats (with at least one message) about brands they can still see, newest first. */
export async function listChats(user, { brandId } = {}) {
  const params = [user.id];
  let extra = '';
  if (brandId !== undefined) {
    params.push(Number(brandId) || 0);
    extra = 'AND c.brand_id = $2';
  }
  const rows = await q(
    `SELECT c.id, c.title, c.updated_at, b.id AS brand_id, b.name AS brand_name, b.status AS brand_status
     FROM chats c JOIN brands b ON b.id = c.brand_id
     WHERE c.user_id = $1 AND ${visibleBrandSql(user)} ${extra}
       AND EXISTS (SELECT 1 FROM chat_messages cm WHERE cm.chat_id = c.id)
     ORDER BY c.updated_at DESC LIMIT 200`,
    params,
  );
  return rows.map((r) => ({ id: r.id, title: r.title, updatedAt: r.updated_at, brand: { id: r.brand_id, name: r.brand_name, status: r.brand_status } }));
}

async function ownChat(user, id) {
  const c = await one('SELECT id, user_id, brand_id, title, created_at, updated_at FROM chats WHERE id = $1', [chatId(id)]);
  if (!c || c.user_id !== user.id) throw new HttpError(404, 'Chat not found.');
  const brand = await getBrand(user, c.brand_id).catch((e) => {
    if (e.status === 404) throw new HttpError(404, 'Chat not found. Its brand may be closed, or you’re no longer assigned to it.');
    throw e;
  });
  return { chat: c, brand };
}

/** Admins: everyone's conversations about one brand (with at least one message), newest first, with who held them. */
export async function listBrandChats(user, brandId) {
  if (!isAdmin(user)) throw new HttpError(403, 'Only admins can see the team’s conversations.');
  const brand = await getBrand(user, brandId);
  const rows = await q(
    `SELECT c.id, c.title, c.created_at, c.updated_at, u.id AS user_id, u.name, u.email, u.avatar_url, u.designation,
            (SELECT count(*)::int FROM chat_messages cm WHERE cm.chat_id = c.id) AS messages
     FROM chats c JOIN users u ON u.id = c.user_id
     WHERE c.brand_id = $1 AND EXISTS (SELECT 1 FROM chat_messages cm WHERE cm.chat_id = c.id)
     ORDER BY c.updated_at DESC LIMIT 300`,
    [brand.id],
  );
  return {
    brand: { id: brand.id, name: brand.name },
    chats: rows.map((r) => ({
      id: r.id,
      title: r.title,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      messages: r.messages,
      owner: { id: r.user_id, name: r.name, email: r.email, avatarUrl: r.avatar_url, designation: r.designation },
    })),
  };
}

const toMessage = (m, { withDraft }) => ({
  id: m.id,
  role: m.role,
  content: m.content,
  refined: m.refined,
  truncated: m.truncated,
  stopped: m.stopped,
  createdAt: m.created_at,
  ...(withDraft && m.draft ? { draft: m.draft } : {}),
});

/** One chat with its messages. The pre-refine draft is included for admins only. Admins may open anyone's chat
 *  (readOnly, with its owner); everyone else only their own. */
export async function getChat(user, id) {
  let chat;
  let brand;
  let owner = null;
  const c = isAdmin(user) ? await one('SELECT c.id, c.user_id, c.brand_id, c.title, c.created_at, c.updated_at, u.name, u.email, u.avatar_url, u.designation FROM chats c JOIN users u ON u.id = c.user_id WHERE c.id = $1', [chatId(id)]) : null;
  if (c && c.user_id !== user.id) {
    chat = c;
    brand = await getBrand(user, c.brand_id);
    owner = { id: c.user_id, name: c.name, email: c.email, avatarUrl: c.avatar_url, designation: c.designation };
  } else {
    ({ chat, brand } = await ownChat(user, id));
  }
  const msgs = await q('SELECT id, role, content, draft, refined, truncated, stopped, created_at FROM chat_messages WHERE chat_id = $1 ORDER BY id', [chat.id]);
  return {
    id: chat.id,
    title: chat.title,
    createdAt: chat.created_at,
    updatedAt: chat.updated_at,
    brand: { id: brand.id, name: brand.name, client: brand.client, status: brand.status },
    messages: msgs.map((m) => toMessage(m, { withDraft: isAdmin(user) })),
    ...(owner ? { readOnly: true, owner } : {}),
  };
}

/** Start a chat about a brand this person can see. Empty chats from earlier attempts are tidied away. */
export async function createChat(user, brandId) {
  const brand = await getBrand(user, brandId);
  await q(`DELETE FROM chats c WHERE c.user_id = $1 AND c.created_at < now() - interval '1 hour' AND NOT EXISTS (SELECT 1 FROM chat_messages m WHERE m.chat_id = c.id)`, [user.id]);
  const c = await one('INSERT INTO chats (user_id, brand_id) VALUES ($1, $2) RETURNING id', [user.id, brand.id]);
  return { id: c.id, brand: { id: brand.id, name: brand.name, client: brand.client, status: brand.status }, title: '', messages: [] };
}

export async function renameChat(user, id, rawTitle) {
  const { chat } = await ownChat(user, id);
  if (typeof rawTitle !== 'string' || !rawTitle.trim()) throw new HttpError(400, 'Give the chat a name.', { field: 'title' });
  const title = titleFrom(rawTitle);
  await q('UPDATE chats SET title = $2 WHERE id = $1', [chat.id, title]);
  return { id: chat.id, title };
}

export async function deleteChat(user, id) {
  const c = await one('SELECT id, user_id FROM chats WHERE id = $1', [chatId(id)]);
  if (!c || c.user_id !== user.id) throw new HttpError(404, 'Chat not found.');
  await q('DELETE FROM chats WHERE id = $1', [c.id]);
  return { ok: true };
}

// One reply at a time per chat (per server process): chat id → AbortController (Stop button).
const inFlight = (globalThis.__copyDeskReplies ??= new Map());

/** Stop the reply being written in this chat (its owner only). What was already shown is kept, marked as stopped. */
export async function stopReply(user, id) {
  const { chat } = await ownChat(user, id);
  const stop = inFlight.get(chat.id);
  if (stop) stop.abort();
  return { stopped: !!stop };
}

/**
 * Checks everything that can fail before any streaming starts (so those errors are normal JSON responses), then
 * returns run(emit), which runs the pipeline and calls emit(event) with:
 *   { type: 'stage', stage: 'generate' | 'refine' }   { type: 'delta', text }   { type: 'done', userMessage, message }
 *   { type: 'stopped' } (stopped before anything was shown: nothing saved)   { type: 'error', error }
 */
export async function prepareTurn(user, id, rawContent) {
  if (typeof rawContent !== 'string' || !rawContent.trim()) throw new HttpError(400, 'Type a message first.', { field: 'content' });
  const content = rawContent.replace(/\r\n/g, '\n').trim();
  if (content.length > MESSAGE_MAX) throw new HttpError(400, `Keep a message under ${MESSAGE_MAX.toLocaleString('en')} characters.`, { field: 'content' });
  if (!config.openrouterKey) throw new HttpError(503, 'The AI isn’t set up on this server (OPENROUTER_API_KEY is missing in .env).');
  const { chat, brand } = await ownChat(user, id);
  if (inFlight.has(chat.id)) throw new HttpError(409, 'A reply is already being written in this chat. Wait for it to finish.');

  const [audits, past] = await Promise.all([
    user.effectiveRole === 'admin' ? '' : auditContext(brand.id), // audits are the members' tool
    q('SELECT role, content FROM chat_messages WHERE chat_id = $1 ORDER BY id DESC LIMIT $2', [chat.id, HISTORY_MAX_MESSAGES]),
  ]);
  // Most recent history that fits the character budget, oldest first, starting with a user message.
  const history = [];
  let chars = 0;
  for (const m of past) {
    chars += m.content.length;
    if (chars > HISTORY_MAX_CHARS) break;
    history.unshift(m);
  }
  while (history.length && history[0].role !== 'user') history.shift();
  const context = brandContext({ brand, user, guideline: await guidelineContext(brand.id), audits });

  const stop = new AbortController();
  const signal = stop.signal;
  inFlight.set(chat.id, stop);
  return async function run(emit) {
    const started = Date.now();
    let shown = ''; // what the person has seen so far (kept if they stop the reply)
    const show = (t) => ((shown += t), emit({ type: 'delta', text: t }));
    let gen = null;
    // Saves the person's message and the reply in one transaction.
    const save = async ({ text, draft = null, refined = false, truncated = false, model = null, cost = null, stopped = false }) => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const u = await client.query('INSERT INTO chat_messages (chat_id, role, content) VALUES ($1, $2, $3) RETURNING id, role, content, draft, refined, truncated, stopped, created_at', [chat.id, 'user', content]);
        const a = await client.query(
          `INSERT INTO chat_messages (chat_id, role, content, draft, refined, truncated, model, cost_usd, stopped)
           VALUES ($1, 'assistant', $2, $3, $4, $5, $6, $7, $8) RETURNING id, role, content, draft, refined, truncated, stopped, created_at`,
          [chat.id, text, draft, refined, truncated, model, cost, stopped],
        );
        await client.query(`UPDATE chats SET updated_at = now(), title = CASE WHEN title = '' THEN $2 ELSE title END WHERE id = $1`, [chat.id, titleFrom(content)]);
        await client.query('COMMIT');
        return { user: u.rows[0], assistant: a.rows[0] };
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    };
    try {
      emit({ type: 'stage', stage: 'generate' });
      const genMessages = await generateMessages({ context, history, content });
      const refineFor = (draft) => refineMessages({ context, request: content, draft });
      // When there are output rules, the draft is not shown: only the refined reply streams to the person.
      const hasRules = !!(await refineMessages({ context, request: '', draft: '' }));
      gen = await streamChat({ messages: genMessages, onText: hasRules ? undefined : show, label: 'generate', signal });

      let final = gen;
      let refined = false;
      let refineFailed = null;
      if (hasRules) {
        emit({ type: 'stage', stage: 'refine' });
        let sent = '';
        try {
          final = await streamChat({ messages: await refineFor(gen.text), onText: (t) => ((sent += t), show(t)), label: 'refine', signal });
          refined = true;
        } catch (e) {
          if (isStopped(e)) throw e;
          // Rules couldn't be applied: fall back to the draft rather than lose the answer, and say so.
          refineFailed = e.message;
          emit({ type: 'reset' });
          shown = '';
          show(gen.text);
          final = gen;
          if (sent) console.warn('[chat] refine step failed mid-stream; sent the draft instead');
        }
      }
      const truncated = /length|max_tokens/i.test(final.finishReason || '');
      const cost = [gen.costUsd, refined ? final.costUsd : null].filter((c) => typeof c === 'number').reduce((a, b) => a + b, 0) || null;

      const saved = await save({ text: final.text, draft: refined ? gen.text : null, refined, truncated, model: final.model, cost });
      const inr = cost != null ? ` · ₹${(cost * config.usdToInr).toFixed(2)}` : '';
      console.log(`[chat] ${user.email} · ${brand.name} · ${refined ? 'generate+refine' : 'generate'}${refineFailed ? ' (refine failed)' : ''} · ${((Date.now() - started) / 1000).toFixed(1)}s${cost != null ? ` · $${cost.toFixed(4)}` : ''}${inr}`);
      emit({
        type: 'done',
        userMessage: toMessage(saved.user, { withDraft: false }),
        message: { ...toMessage(saved.assistant, { withDraft: isAdmin(user) }), ...(refineFailed ? { refineFailed } : {}) },
        title: chat.title || titleFrom(content),
      });
    } catch (e) {
      if (isStopped(e) || signal.aborted) {
        // Stopped: keep what the person already saw (marked as stopped); if nothing was shown, save nothing.
        console.log(`[chat] ${user.email} · ${brand.name} · stopped after ${((Date.now() - started) / 1000).toFixed(1)}s`);
        if (!shown.trim()) return emit({ type: 'stopped' });
        try {
          const saved = await save({ text: shown, draft: gen && shown !== gen.text ? gen.text : null, stopped: true });
          return emit({
            type: 'done',
            userMessage: toMessage(saved.user, { withDraft: false }),
            message: toMessage(saved.assistant, { withDraft: isAdmin(user) }),
            title: chat.title || titleFrom(content),
          });
        } catch (err) {
          console.error('[chat] saving a stopped reply failed', err);
          return emit({ type: 'error', error: 'The reply was stopped, but couldn’t be saved.' });
        }
      }
      if (!e.userFacing && !(e.name === 'LlmError' || e.constructor?.name === 'LlmError')) console.error('[chat] turn failed', e);
      emit({ type: 'error', error: e.message || 'Something went wrong. Please try again.' });
    } finally {
      if (inFlight.get(chat.id) === stop) inFlight.delete(chat.id);
    }
  };
}
