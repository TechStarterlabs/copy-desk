// Google PageSpeed Insights (v5) for one URL, mobile and desktop. Real Lighthouse runs on Google's side plus real-user
// field data (CrUX) when Google has it. Needs PAGESPEED_API_KEY: without one, Google's shared allowance is usually
// used up (HTTP 429), and we report that plainly instead of guessing.
import { throwIfStopped } from '@/server/utils/stop.js';
import { config } from '@/server/config.js';

const ENDPOINT = 'https://www.googleapis.com/pagespeedonline/v5/runPagespeed';
const TIMEOUT_MS = 90000;

const ms = (v) => (typeof v === 'number' ? Math.round(v) : null);

function summarise(json) {
  const lh = json.lighthouseResult || {};
  const a = lh.audits || {};
  const metric = (k) => (a[k] ? { value: a[k].displayValue || '', score: a[k].score } : null);
  const opportunities = Object.values(a)
    .filter((x) => x.details?.type === 'opportunity' && (x.details.overallSavingsMs > 50 || x.details.overallSavingsBytes > 20000) && x.score !== null && x.score < 0.9)
    .sort((p, q) => (q.details.overallSavingsMs || 0) - (p.details.overallSavingsMs || 0))
    .slice(0, 8)
    .map((x) => ({ title: x.title, savingsMs: ms(x.details.overallSavingsMs), savingsKb: x.details.overallSavingsBytes ? Math.round(x.details.overallSavingsBytes / 1024) : null }));
  const field = json.loadingExperience?.metrics || null;
  return {
    score: typeof lh.categories?.performance?.score === 'number' ? Math.round(lh.categories.performance.score * 100) : null,
    metrics: {
      lcp: metric('largest-contentful-paint'),
      fcp: metric('first-contentful-paint'),
      cls: metric('cumulative-layout-shift'),
      tbt: metric('total-blocking-time'),
      speedIndex: metric('speed-index'),
    },
    field: field
      ? {
          overall: json.loadingExperience.overall_category || null,
          lcpMs: field.LARGEST_CONTENTFUL_PAINT_MS?.percentile ?? null,
          inpMs: field.INTERACTION_TO_NEXT_PAINT?.percentile ?? null,
          cls: field.CUMULATIVE_LAYOUT_SHIFT_SCORE?.percentile != null ? field.CUMULATIVE_LAYOUT_SHIFT_SCORE.percentile / 100 : null,
        }
      : null,
    opportunities,
    finalUrl: lh.finalDisplayedUrl || lh.finalUrl || json.id,
  };
}

async function run(url, strategy, signal) {
  const p = new URLSearchParams({ url, strategy, category: 'performance' });
  if (config.pagespeedKey) p.set('key', config.pagespeedKey);
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(`${ENDPOINT}?${p}`, { signal: signal ? AbortSignal.any([ctrl.signal, signal]) : ctrl.signal });
    const json = await r.json().catch(() => ({}));
    if (!r.ok) {
      const why = json.error?.message || `HTTP ${r.status}`;
      if (r.status === 429) {
        return { error: config.pagespeedKey ? 'Google’s PageSpeed quota for our key is used up for now. Try again later.' : 'Google’s free shared PageSpeed allowance is used up. Add a PAGESPEED_API_KEY (free from Google Cloud) to .env to run this.' };
      }
      return { error: `PageSpeed Insights couldn’t test this page (${why.slice(0, 200)}).` };
    }
    return summarise(json);
  } catch (e) {
    return { error: e.name === 'AbortError' ? 'PageSpeed Insights took too long to answer. Try again later.' : `Couldn’t reach PageSpeed Insights (${e.message}).` };
  } finally {
    clearTimeout(t);
  }
}

/** { mobile, desktop, ok } — each side is a summary or { error }. ok = at least one side worked. */
export async function pageSpeed(url, { signal = null } = {}) {
  const [mobile, desktop] = await Promise.all([run(url, 'mobile', signal), run(url, 'desktop', signal)]);
  throwIfStopped(signal);
  return { mobile, desktop, ok: !mobile.error || !desktop.error, url, testedAt: new Date().toISOString() };
}
