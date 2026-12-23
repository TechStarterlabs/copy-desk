// Brand-scoped chats. Rules:
//  • A chat belongs to the person who started it and is about one brand. Only its owner can continue, rename or
//    delete it. Admins can also READ everyone's chats about a brand (listBrandChats, read-only getChat); members can't.
//  • Opening or continuing a chat needs access to its brand right now (getBrand applies the role rule), so a member
//    who is unassigned, or whose brand is closed, loses access to those chats; nothing is deleted.
//  • A turn runs the pipeline: generate (prompts/system.md + brand context + history) → refine (prompts/output-rules.md,
//    skipped while that file is empty). The final step is streamed to the browser. The question and the reply are
//    saved together when the reply is complete, so a failed turn leaves no half-answered question behind.
import { streamChat } from '@/server/ai/llm.js';
import { brandContext, generateMessages, refineMessages } from '@/server/ai/prompts.js';
import { isAdmin } from '@/server/auth/roles.js';
import { config } from '@/server/config.js';
import { prisma } from '@/server/db/prisma.js';
import { HttpError } from '@/server/http/errors.js';
import { auditContext } from '@/server/services/audits.js';
import { getBrand, visibleBrandWhere } from '@/server/services/brands.js';
import { guidelineContext } from '@/server/services/guidelines.js';
import { knowledgeContext } from '@/server/services/knowledge.js';
import { parseId } from '@/server/utils/ids.js';
import { isStopped } from '@/server/utils/stop.js';

const MESSAGE_MAX = 8000;
const HISTORY_MAX_MESSAGES = 40;
const HISTORY_MAX_CHARS = 120000;
const TITLE_MAX = 80;

const chatId = (id) => parseId(id, 'Chat not found.');
const titleFrom = (text) => {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > TITLE_MAX ? `${t.slice(0, TITLE_MAX - 1).trimEnd()}…` : t;
};
const ownerSelect = { id: true, name: true, email: true, avatarUrl: true, designation: true };
const messageSelect = { id: true, role: true, content: true, draft: true, refined: true, truncated: true, stopped: true, createdAt: true };
const brandRef = (b) => ({ id: b.id, name: b.name, client: b.client, status: b.status });

/** This person's chats (with at least one message) about brands they can still see, newest first. */
export async function listChats(user, { brandId } = {}) {
  const rows = await prisma.chat.findMany({
    where: {
      userId: user.id,
      brand: visibleBrandWhere(user),
      messages: { some: {} },
      ...(brandId !== undefined ? { brandId: Number(brandId) || 0 } : {}),
    },
    select: { id: true, title: true, updatedAt: true, brand: { select: { id: true, name: true, status: true } } },
    orderBy: { updatedAt: 'desc' },
    take: 200,
  });
  return rows.map((r) => ({ id: r.id, title: r.title, updatedAt: r.updatedAt, brand: r.brand }));
}

async function ownChat(user, id) {
  const chat = await prisma.chat.findUnique({ where: { id: chatId(id) }, select: { id: true, userId: true, brandId: true, title: true, createdAt: true, updatedAt: true } });
  if (!chat || chat.userId !== user.id) throw new HttpError(404, 'Chat not found.');
  const brand = await getBrand(user, chat.brandId).catch((e) => {
    if (e.status === 404) throw new HttpError(404, 'Chat not found. Its brand may be closed, or you’re no longer assigned to it.');
    throw e;
  });
  return { chat, brand };
}

/** Admins: everyone's conversations about one brand (with at least one message), newest first, with who held them. */
export async function listBrandChats(user, brandId) {
  if (!isAdmin(user)) throw new HttpError(403, 'Only admins can see the team’s conversations.');
  const brand = await getBrand(user, brandId);
  const rows = await prisma.chat.findMany({
    where: { brandId: brand.id, messages: { some: {} } },
    select: { id: true, title: true, createdAt: true, updatedAt: true, user: { select: ownerSelect }, _count: { select: { messages: true } } },
    orderBy: { updatedAt: 'desc' },
    take: 300,
  });
  return {
    brand: { id: brand.id, name: brand.name },
    chats: rows.map((r) => ({ id: r.id, title: r.title, createdAt: r.createdAt, updatedAt: r.updatedAt, messages: r._count.messages, owner: r.user })),
  };
}

const toMessage = (m, { withDraft }) => ({
  id: m.id,
  role: m.role,
  content: m.content,
  refined: m.refined,
  truncated: m.truncated,
  stopped: m.stopped,
  createdAt: m.createdAt,
  ...(withDraft && m.draft ? { draft: m.draft } : {}),
});

/** One chat with its messages. The pre-refine draft is included for admins only. Admins may open anyone's chat
 *  (readOnly, with its owner); everyone else only their own. */
export async function getChat(user, id) {
  let chat;
  let brand;
  let owner = null;
  const other = isAdmin(user)
    ? await prisma.chat.findUnique({ where: { id: chatId(id) }, select: { id: true, userId: true, brandId: true, title: true, createdAt: true, updatedAt: true, user: { select: ownerSelect } } })
    : null;
  if (other && other.userId !== user.id) {
    chat = other;
    brand = await getBrand(user, other.brandId);
    owner = other.user;
  } else {
    ({ chat, brand } = await ownChat(user, id));
  }
  const messages = await prisma.chatMessage.findMany({ where: { chatId: chat.id }, select: messageSelect, orderBy: { id: 'asc' } });
  return {
    id: chat.id,
    title: chat.title,
    createdAt: chat.createdAt,
    updatedAt: chat.updatedAt,
    brand: brandRef(brand),
    messages: messages.map((m) => toMessage(m, { withDraft: isAdmin(user) })),
    ...(owner ? { readOnly: true, owner } : {}),
  };
}

/** Start a chat about a brand this person can see. Empty chats from earlier attempts are tidied away. */
export async function createChat(user, brandId) {
  const brand = await getBrand(user, brandId);
  await prisma.chat.deleteMany({ where: { userId: user.id, createdAt: { lt: new Date(Date.now() - 3600000) }, messages: { none: {} } } });
  const chat = await prisma.chat.create({ data: { userId: user.id, brandId: brand.id }, select: { id: true } });
  return { id: chat.id, brand: brandRef(brand), title: '', messages: [] };
}

export async function renameChat(user, id, rawTitle) {
  const { chat } = await ownChat(user, id);
  if (typeof rawTitle !== 'string' || !rawTitle.trim()) throw new HttpError(400, 'Give the chat a name.', { field: 'title' });
  const title = titleFrom(rawTitle);
  await prisma.chat.update({ where: { id: chat.id }, data: { title } });
  return { id: chat.id, title };
}

export async function deleteChat(user, id) {
  const chat = await prisma.chat.findUnique({ where: { id: chatId(id) }, select: { id: true, userId: true } });
  if (!chat || chat.userId !== user.id) throw new HttpError(404, 'Chat not found.');
  await prisma.chat.delete({ where: { id: chat.id } });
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

/** Saves the person's message and the reply in one transaction, and names the chat after its first message. */
function saveTurn(chatId, content, { text, draft = null, refined = false, truncated = false, model = null, cost = null, stopped = false }) {
  return prisma.$transaction(async (tx) => {
    const userMessage = await tx.chatMessage.create({ data: { chatId, role: 'user', content }, select: messageSelect });
    const assistant = await tx.chatMessage.create({
      data: { chatId, role: 'assistant', content: text, draft, refined, truncated, model, costUsd: cost, stopped },
      select: messageSelect,
    });
    await tx.chat.update({ where: { id: chatId }, data: { updatedAt: new Date() } });
    await tx.chat.updateMany({ where: { id: chatId, title: '' }, data: { title: titleFrom(content) } });
    return { user: userMessage, assistant };
  });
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
    prisma.chatMessage.findMany({ where: { chatId: chat.id }, select: { role: true, content: true }, orderBy: { id: 'desc' }, take: HISTORY_MAX_MESSAGES }),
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
  const [guideline, knowledge] = await Promise.all([guidelineContext(brand.id), knowledgeContext(brand.id)]);
  const context = brandContext({ brand, user, knowledge, guideline, audits });

  const stop = new AbortController();
  const signal = stop.signal;
  inFlight.set(chat.id, stop);
  return async function run(emit) {
    const started = Date.now();
    let shown = ''; // what the person has seen so far (kept if they stop the reply)
    const show = (t) => ((shown += t), emit({ type: 'delta', text: t }));
    const save = (reply) => saveTurn(chat.id, content, reply);
    let gen = null;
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
