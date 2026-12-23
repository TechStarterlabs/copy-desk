// Keeps AI spending small and predictable. Every request to the model goes through here (src/server/ai/llm.js):
//   1. Only Claude Haiku may be used (MODEL in .env must be a Haiku model).
//   2. Before a request, its worst-case cost is worked out from the prompt size and the output limit, at Haiku's
//      prices. A request that could cost more than AI_MAX_INR_PER_CALL (default ₹6) is refused.
//   3. Every request is recorded in ai_usage, and its worst case is reserved before it's sent. Once today's total
//      (India time) would pass AI_DAILY_BUDGET_INR (default ₹20), the AI is paused until midnight.
// The reservation is replaced by the real billed cost (from OpenRouter) when the request ends.
import { config } from '@/server/config.js';
import { prisma } from '@/server/db/prisma.js';
import { HttpError } from '@/server/http/errors.js';

const inr = (usd) => usd * config.usdToInr;
export const isHaiku = (id) => /claude-haiku/i.test(String(id || ''));

// A safe overestimate of prompt tokens: about 3 characters per token (English is closer to 4).
const promptTokens = (body) => Math.ceil(JSON.stringify(body.messages || []).length / 3) + 50;

export function worstCaseUsd(body) {
  return promptTokens(body) * config.ai.priceInPerToken + (body.max_tokens || config.maxOutputTokens) * config.ai.priceOutPerToken;
}

// Midnight today in India (UTC+5:30, no daylight saving), as a Date.
const IST_OFFSET_MS = 330 * 60 * 1000;
function startOfTodayIndia() {
  const ist = new Date(Date.now() + IST_OFFSET_MS);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - IST_OFFSET_MS);
}

/** Today's spend in US dollars (reservations included). */
async function spentTodayUsd(db = prisma) {
  const r = await db.aiUsage.aggregate({ _sum: { costUsd: true }, where: { at: { gte: startOfTodayIndia() } } });
  return Number(r._sum.costUsd ?? 0);
}

/** Today's spend in rupees (reservations included). */
export const spentTodayInr = async () => inr(await spentTodayUsd());

/**
 * Check the model and the limits, then reserve the worst-case cost. Returns the reservation id.
 * Throws a user-facing error (and sends nothing) if the request isn't allowed.
 */
export async function reserve(body, label) {
  if (!isHaiku(body.model)) throw new HttpError(503, `Copy Desk only runs on Claude Haiku, but MODEL in .env is “${body.model}”. Set MODEL=anthropic/claude-haiku-5.5 and restart.`);
  const worst = worstCaseUsd(body);
  if (inr(worst) > config.ai.maxInrPerCall) {
    throw new HttpError(413, `That request is too big: it could cost up to ₹${inr(worst).toFixed(2)}, and the limit is ₹${config.ai.maxInrPerCall} per request. Try a shorter message or start a new chat.`);
  }
  return prisma.$transaction(
    async (tx) => {
      // One check-and-reserve at a time, across every server process (released when the transaction ends).
      // $executeRaw, not $queryRaw: the lock function returns void, which Prisma can't read back as a column.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('tsl-ai-budget'))`;
      const spent = inr(await spentTodayUsd(tx));
      if (spent + inr(worst) > config.ai.dailyBudgetInr) {
        throw new HttpError(429, `The AI is paused for today: Copy Desk has used ₹${spent.toFixed(2)} of its ₹${config.ai.dailyBudgetInr} daily limit. It starts again at midnight (India time).`, { budget: true });
      }
      const row = await tx.aiUsage.create({ data: { label, model: body.model, costUsd: worst, estimated: true }, select: { id: true } });
      return row.id;
    },
    { maxWait: 10000, timeout: 15000 },
  );
}

/**
 * Replace a reservation with what was really billed. costUsd null (unknown) → estimate from the token counts;
 * nothing sent or billed → 0.
 */
export async function settle(id, { costUsd = null, usage = null, model = null, billed = true } = {}) {
  if (!id) return;
  let cost = costUsd;
  if (cost == null && billed && usage?.prompt_tokens != null) cost = usage.prompt_tokens * config.ai.priceInPerToken + (usage.completion_tokens || 0) * config.ai.priceOutPerToken;
  if (cost == null && billed) return; // unknown: keep the worst-case reservation, to stay on the safe side
  await prisma.aiUsage
    .update({
      where: { id },
      data: {
        costUsd: billed ? cost : 0,
        estimated: false,
        ...(model ? { model } : {}),
        inputTokens: usage?.prompt_tokens ?? null,
        outputTokens: usage?.completion_tokens ?? null,
      },
    })
    .catch((e) => console.error('[ai-budget] settle failed', e.message));
}
