// OpenRouter client for the chat (same provider, key and error wording as the CRO Audit tool's server/llm.js).
// Always streams, so long replies never hit an HTTP timeout. A request is retried (with backoff) only while nothing
// has been streamed yet; once text has gone to the person, a failure is reported instead of silently restarting.
// The billed cost comes back in OpenRouter's usage block.
import { StoppedError, throwIfStopped } from '@/server/utils/stop.js';
import { config } from '@/server/config.js';
import { HttpError } from '@/server/http/errors.js';
import { reserve, settle } from '@/server/ai/budget.js';

const BASE_URL = (process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');
const ENDPOINT = `${BASE_URL}/chat/completions`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class LlmError extends Error {
  constructor(message, { status, retryable = false } = {}) {
    super(message);
    this.status = status;
    this.retryable = retryable;
  }
}

function describeHttpError(status, body) {
  const detail = body?.error?.message || body?.message || '';
  if (status === 401) return new LlmError('OpenRouter rejected the API key (401). Check OPENROUTER_API_KEY in .env (openrouter.ai/keys) and restart the server.', { status });
  if (status === 402) return new LlmError('The OpenRouter account is out of credits (402). Top up at openrouter.ai/credits.', { status });
  if (status === 403) return new LlmError(`OpenRouter refused the request (403)${detail ? `: ${detail}` : ''}.`, { status });
  if (status === 404) return new LlmError(`The model isn’t available on OpenRouter (404)${detail ? `: ${detail}` : ''}. Check MODEL in .env.`, { status });
  if (status === 400) return new LlmError(`OpenRouter rejected the request (400)${detail ? `: ${detail}` : ''}.`, { status });
  if (status === 408 || status === 429 || status >= 500) return new LlmError(`The AI provider is busy or unavailable (${status})${detail ? `: ${detail}` : ''}.`, { status, retryable: true });
  return new LlmError(`OpenRouter error ${status}${detail ? `: ${detail}` : ''}.`, { status });
}

/**
 * One streamed chat completion.
 * @param {{ messages: {role:string, content:string}[], onText?: (delta:string) => void, maxTokens?: number, label?: string }} opts
 * @returns {Promise<{ text: string, finishReason: string|null, costUsd: number|null, usage: object, model: string }>}
 */
export async function streamChat({ messages, onText, maxTokens = config.maxOutputTokens, label = 'chat', extraBody = null, signal = null }) {
  throwIfStopped(signal);
  if (!config.openrouterKey) throw new HttpError(503, 'The AI isn’t set up on this server (OPENROUTER_API_KEY is missing in .env).');
  const body = {
    model: config.model.id,
    messages,
    max_tokens: maxTokens,
    stream: true,
    usage: { include: true },
    ...(config.model.reasoning ? { reasoning: { effort: config.model.reasoning } } : {}),
    ...(extraBody || {}),
  };

  const maxAttempts = 4;
  for (let attempt = 1; ; attempt++) {
    let streamed = false;
    let sent = false; // the request reached the provider (it may bill for it)
    let reservation = null;
    // Idle timeout: the provider must send something at least every LLM_REQUEST_TIMEOUT_MS.
    const ctl = new AbortController();
    const onStop = () => ctl.abort(new StoppedError());
    signal?.addEventListener('abort', onStop, { once: true });
    let timer;
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => ctl.abort(new Error(`no response from the AI provider within ${Math.round(config.llmRequestTimeoutMs / 1000)}s`)), config.llmRequestTimeoutMs);
    };
    try {
      reservation = await reserve(body, label); // Haiku only, per-request cap, daily limit
      arm();
      sent = true;
      const res = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { Authorization: `Bearer ${config.openrouterKey}`, 'Content-Type': 'application/json', 'X-Title': 'TSL Copy Desk' },
        body: JSON.stringify(body),
        signal: ctl.signal,
      });
      if (!res.ok) {
        let json = null;
        try {
          json = JSON.parse(await res.text());
        } catch {}
        const err = describeHttpError(res.status, json);
        await settle(reservation, { billed: false });
        reservation = null;
        if (err.retryable && attempt < maxAttempts) {
          const retryAfter = Number(res.headers.get('retry-after'));
          await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 20000) : 1500 * 2 ** (attempt - 1));
          signal?.removeEventListener('abort', onStop);
          throwIfStopped(signal);
          continue;
        }
        throw err;
      }

      // Server-sent events: "data: {json}" lines, ": comments" as keep-alives, "data: [DONE]" at the end.
      let text = '';
      let finishReason = null;
      let usage = {};
      let model = config.model.id;
      const decoder = new TextDecoder();
      let buf = '';
      for await (const chunk of res.body) {
        arm();
        buf += decoder.decode(chunk, { stream: true });
        let nl;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trim();
          if (data === '[DONE]') continue;
          let json;
          try {
            json = JSON.parse(data);
          } catch {
            continue;
          }
          if (json.error) {
            const status = Number(json.error.code) || 502;
            const err = describeHttpError(status, json);
            err.midStream = streamed;
            throw err;
          }
          if (json.model) model = json.model;
          const choice = json.choices?.[0];
          const delta = choice?.delta?.content;
          if (delta) {
            text += delta;
            streamed = true;
            onText?.(delta);
          }
          if (choice?.finish_reason) finishReason = choice.finish_reason;
          if (json.usage) usage = json.usage;
        }
      }
      clearTimeout(timer);
      signal?.removeEventListener('abort', onStop);
      await settle(reservation, { costUsd: typeof usage.cost === 'number' ? usage.cost : null, usage, model });
      reservation = null;
      if (!text.trim()) {
        if (/content_filter|refusal/i.test(finishReason || '')) throw new LlmError('The model declined to answer that. Try rephrasing the request.');
        if (attempt < maxAttempts) continue; // empty reply: try again
        throw new LlmError('The model returned an empty reply. Please try again.', { retryable: true });
      }
      return { text, finishReason, costUsd: typeof usage.cost === 'number' ? usage.cost : null, usage, model, label };
    } catch (e) {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onStop);
      // Stopped by the person: no retry. If it was sent, the worst-case reservation stays (it may have been billed).
      if (signal?.aborted) {
        if (reservation && !sent) await settle(reservation, { billed: false });
        throw new StoppedError();
      }
      // Never sent → nothing billed. Sent but failed → keep the worst-case reservation (it may have been billed).
      if (reservation && !sent) await settle(reservation, { billed: false });
      if (e instanceof HttpError) throw e;
      const retryable = e instanceof LlmError ? e.retryable : true; // network errors and idle timeouts
      if (!streamed && retryable && attempt < maxAttempts) {
        await sleep(1500 * 2 ** (attempt - 1));
        throwIfStopped(signal);
        continue;
      }
      if (e instanceof LlmError) throw e;
      const why = ctl.signal.reason?.message || e.message;
      throw new LlmError(streamed ? `The reply was cut off (${why}). Please try again.` : `Couldn’t reach the AI provider (${why}).`, { retryable: true });
    }
  }
}

/**
 * One completion that must return a JSON object matching `schema` (OpenRouter structured outputs).
 * Falls back to plain JSON mode once if the provider rejects the schema. Returns { data, costUsd, usage, model }.
 */
export async function completeJson({ messages, schema, name = 'result', maxTokens = 8000, label = 'json', signal = null }) {
  let useSchema = true;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const response_format = useSchema ? { type: 'json_schema', json_schema: { name, strict: true, schema } } : { type: 'json_object' };
    let r;
    try {
      r = await streamChat({ messages, maxTokens, label, extraBody: { response_format }, signal });
    } catch (e) {
      if (useSchema && e.status === 400 && /response_format|json_schema|structured|schema/i.test(e.message)) {
        useSchema = false;
        continue;
      }
      throw e;
    }
    let s = r.text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '');
    const a = s.indexOf('{');
    const b = s.lastIndexOf('}');
    if (a >= 0 && b > a) s = s.slice(a, b + 1);
    try {
      return { data: JSON.parse(s), costUsd: r.costUsd, usage: r.usage, model: r.model, truncated: r.finishReason === 'length' };
    } catch {
      if (r.finishReason === 'length') throw new LlmError('The AI’s answer was too long and got cut off. Please try again.');
      if (attempt === 3) throw new LlmError('The AI returned something that wasn’t valid JSON. Please try again.');
    }
  }
}
