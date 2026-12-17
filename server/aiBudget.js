// Keeps AI spending small and predictable. Every request to the model goes through here (server/llm.js):
//   1. Only Claude Haiku may be used (MODEL in .env must be a Haiku model).
//   2. Before a request, its worst-case cost is worked out from the prompt size and the output limit, at Haiku's
//      prices. A request that could cost more than AI_MAX_INR_PER_CALL (default ₹6) is refused.
//   3. Every request is recorded in ai_usage, and its worst case is reserved before it's sent. Once today's total
//      (India time) would pass AI_DAILY_BUDGET_INR (default ₹20), the AI is paused until midnight.
// The reservation is replaced by the real billed cost (from OpenRouter) when the request ends.
import { config } from './config.js';
import { HttpError } from './auth.js';
import { pool, q, one } from './db.js';

const inr = (usd) => usd * config.usdToInr;
export const isHaiku = (id) => /claude-haiku/i.test(String(id || ''));

// A safe overestimate of prompt tokens: about 3 characters per token (English is closer to 4).
const promptTokens = (body) => Math.ceil(JSON.stringify(body.messages || []).length / 3) + 50;

export function worstCaseUsd(body) {
  return promptTokens(body) * config.ai.priceInPerToken + (body.max_tokens || config.maxOutputTokens) * config.ai.priceOutPerToken;
}

const TODAY = `at >= (date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')`;

/** Today's spend in rupees (reservations included). */
export async function spentTodayInr() {
  const r = await one(`SELECT coalesce(sum(cost_usd), 0)::float AS usd FROM ai_usage WHERE ${TODAY}`);
  return inr(r.usd);
}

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
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query("SELECT pg_advisory_xact_lock(hashtext('tsl-ai-budget'))"); // one check-and-reserve at a time
    const { rows } = await c.query(`SELECT coalesce(sum(cost_usd), 0)::float AS usd FROM ai_usage WHERE ${TODAY}`);
    const spent = inr(rows[0].usd);
    if (spent + inr(worst) > config.ai.dailyBudgetInr) {
      await c.query('ROLLBACK');
      throw new HttpError(429, `The AI is paused for today: Copy Desk has used ₹${spent.toFixed(2)} of its ₹${config.ai.dailyBudgetInr} daily limit. It starts again at midnight (India time).`, { budget: true });
    }
    const r = await c.query('INSERT INTO ai_usage (label, model, cost_usd, estimated) VALUES ($1, $2, $3, true) RETURNING id', [label, body.model, worst]);
    await c.query('COMMIT');
    return r.rows[0].id;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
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
  await q('UPDATE ai_usage SET cost_usd = $2, estimated = false, model = coalesce($3, model), input_tokens = $4, output_tokens = $5 WHERE id = $1', [
    id,
    billed ? cost : 0,
    model,
    usage?.prompt_tokens ?? null,
    usage?.completion_tokens ?? null,
  ]).catch((e) => console.error('[ai-budget] settle failed', e.message));
}
