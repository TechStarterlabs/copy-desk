// Audits: a person picks audit tasks for a brand (server/audit-tasks.js), and this runs them on REAL data:
//   1. the brand's website, read with a real browser (web/siteCrawler.js): copy, headings, hero, SEO facts, timings
//   2. internal links, checked by the server (technical audit)
//   3. competitor home pages, only the ones the person gives
//   4. Google PageSpeed Insights (web/pagespeed.js) when a task needs it
// Then one Claude Haiku call per task turns that evidence into a structured result, and one more call writes the summary.
// Rules: the AI may only use the evidence; sources are checked against the pages we really fetched (anything else is
// dropped); a task whose data couldn't be measured says so instead of guessing. Output is text only (no PDF).
// Audits run as background jobs in this process (one per person, a few at a time); the page polls GET /api/audits/:id.
import { spentTodayInr } from '@/server/ai/budget.js';
import { completeJson } from '@/server/ai/llm.js';
import { isAdmin } from '@/server/auth/roles.js';
import { AUDIT_TASKS, TASKS_BY_KEY } from '@/server/catalog/audit-tasks.js';
import { config } from '@/server/config.js';
import { Prisma, prisma } from '@/server/db/prisma.js';
import { HttpError } from '@/server/http/errors.js';
import { getBrand } from '@/server/services/brands.js';
import { guidelineContext } from '@/server/services/guidelines.js';
import { parseId } from '@/server/utils/ids.js';
import { isStopped, throwIfStopped } from '@/server/utils/stop.js';
import { pageSpeed } from '@/server/web/pagespeed.js';
import { crawlSite } from '@/server/web/siteCrawler.js';
import { assertPublicUrl, isPublicHost, normalizeUrl } from '@/server/web/urlSafety.js';

const MAX_JOBS = 2;
const TASK_CONCURRENCY = 3;
const TASK_MAX_TOKENS = 6500; // a full result is ~2–4k tokens; the cap only stops a runaway answer
const SUMMARY_MAX_TOKENS = 1500;
const EVIDENCE_MAX = 24000; // characters of evidence per task (≈ 8k tokens)
const MAX_COMPETITORS = 3;
const LINKS_TO_CHECK = 40;
const running = (globalThis.__tslAuditRuns ??= new Map()); // audit id → { userId, stop: AbortController }

// Audits are the team members' tool: admins (unless viewing as a member) get 403 on every audit endpoint.
const requireMember = (user) => {
  if (isAdmin(user)) throw new HttpError(403, 'Audits are for team members. Use “View as member” to see them.');
};
const inr = (usd) => usd * config.usdToInr;
const trim = (s, n) => (s && s.length > n ? `${s.slice(0, n)} […cut]` : s || '');
const keyOf = (u) => {
  try {
    const x = new URL(u);
    x.hash = '';
    return `${x.hostname.replace(/^www\./, '')}${x.pathname.replace(/\/+$/, '')}${x.search}`.toLowerCase();
  } catch {
    return null;
  }
};

// ---------- reading ----------
const toAudit = (a, { full = false } = {}) =>
  a && {
    id: a.id,
    brandId: a.brandId,
    tasks: a.tasks,
    url: a.url,
    competitors: a.competitors,
    status: a.status,
    stage: a.stage,
    error: a.error,
    createdAt: a.createdAt,
    finishedAt: a.finishedAt,
    by: a.user ? { id: a.user.id, name: a.user.name, avatarUrl: a.user.avatarUrl } : null,
    headline: a.summary?.headline || null,
    done: (a.results || []).length,
    ...(full ? { results: a.results || [], summary: a.summary || null } : {}),
  };

const withUser = { user: { select: { id: true, name: true, avatarUrl: true } } };

/** This brand's audits, newest first (everyone who can see the brand sees its audits: they are team work). */
export async function listAudits(user, brandId) {
  requireMember(user);
  const brand = await getBrand(user, brandId);
  const rows = await prisma.audit.findMany({ where: { brandId: brand.id }, include: withUser, orderBy: { createdAt: 'desc' }, take: 30 });
  return { audits: rows.map((a) => toAudit(a)) };
}

async function visibleAudit(user, id) {
  const a = await prisma.audit.findUnique({ where: { id: parseId(id, 'Audit not found.') }, include: withUser });
  if (!a) throw new HttpError(404, 'Audit not found.');
  await getBrand(user, a.brandId).catch(() => {
    throw new HttpError(404, 'Audit not found.');
  });
  return a;
}

export async function getAudit(user, id) {
  requireMember(user);
  return { audit: toAudit(await visibleAudit(user, id), { full: true }) };
}

export async function deleteAudit(user, id) {
  requireMember(user);
  const a = await visibleAudit(user, id);
  if (a.userId !== user.id) throw new HttpError(403, 'Only the person who ran this audit can delete it.');
  if (a.status === 'working') throw new HttpError(409, 'This audit is still running. Stop it first, or wait for it to finish.');
  await prisma.audit.delete({ where: { id: a.id } });
  return { ok: true };
}

/** Stop a running audit (only the person who ran it). Results finished so far are kept; no more AI calls are made. */
export async function stopAudit(user, id) {
  requireMember(user);
  const a = await visibleAudit(user, id);
  if (a.userId !== user.id) throw new HttpError(403, 'Only the person who ran this audit can stop it.');
  running.get(a.id)?.stop.abort();
  running.delete(a.id);
  await prisma.audit.updateMany({ where: { id: a.id, status: 'working' }, data: { status: 'stopped', stage: null, error: null, finishedAt: new Date() } });
  return getAudit(user, a.id);
}

/** What the chat model is told about the brand's latest finished audit ('' when there is none). */
export async function auditContext(brandId) {
  const r = await prisma.audit.findFirst({
    where: { brandId, status: 'done', createdAt: { gt: new Date(Date.now() - 60 * 86400000) } },
    select: { results: true, summary: true, createdAt: true },
    orderBy: { createdAt: 'desc' },
  });
  if (!r) return '';
  const lines = [`Audit of ${r.createdAt.toISOString().slice(0, 10)}${r.summary?.headline ? `: ${r.summary.headline}` : ''}`];
  for (const t of r.results || []) {
    if (t.status !== 'done') continue;
    lines.push(`- ${t.label}: ${t.summary}`);
    for (const i of (t.issues || []).slice(0, 3)) lines.push(`  - Issue (${i.severity}): ${i.issue}`);
  }
  return trim(lines.join('\n'), 2500);
}

// ---------- starting ----------
// Worst case of one task call and of the summary call, in rupees (same formula as ai/budget.js).
const worstInr = (inputChars, maxTokens) => inr((inputChars / 3 + 50) * config.ai.priceInPerToken + maxTokens * config.ai.priceOutPerToken);

function cleanUrlList(v) {
  if (v === undefined || v === null || v === '') return [];
  const raw = Array.isArray(v) ? v : String(v).split(/[\s,]+/);
  const list = raw.map((s) => String(s).trim()).filter(Boolean);
  if (list.length > MAX_COMPETITORS) throw new HttpError(400, `Add up to ${MAX_COMPETITORS} competitor websites.`, { field: 'competitors' });
  return [...new Map(list.map((s) => {
    const u = normalizeUrl(s);
    return [keyOf(u.href), u.href];
  })).values()];
}

export async function startAudit(user, brandId, input = {}) {
  requireMember(user);
  const brand = await getBrand(user, brandId);
  const tasks = Array.isArray(input.tasks) ? [...new Set(input.tasks)] : [];
  if (!tasks.length) throw new HttpError(400, 'Pick at least one audit task.', { field: 'tasks' });
  if (tasks.some((k) => !TASKS_BY_KEY[k])) throw new HttpError(400, 'Unknown audit task. Reload the page and try again.', { field: 'tasks' });
  const ordered = AUDIT_TASKS.filter((t) => tasks.includes(t.key)).map((t) => t.key);

  const rawUrl = String(input.url || '').trim() || brand.website;
  if (!rawUrl) throw new HttpError(400, 'Add the brand’s website first.', { field: 'url' });
  let site;
  try {
    site = normalizeUrl(rawUrl);
  } catch (e) {
    throw new HttpError(400, e.message, { field: 'url' });
  }
  await assertPublicUrl(site).catch((e) => {
    throw new HttpError(400, e.message, { field: 'url' });
  });
  const competitors = cleanUrlList(input.competitors).filter((c) => keyOf(c) !== keyOf(site.href));
  for (const c of competitors) await assertPublicUrl(new URL(c)).catch((e) => {
    throw new HttpError(400, e.message, { field: 'competitors' });
  });
  if (ordered.includes('competitor-analysis') && !competitors.length) {
    throw new HttpError(400, 'Competitor analysis needs at least one competitor website. Add it below the tasks.', { field: 'competitors' });
  }
  if (!config.openrouterKey) throw new HttpError(503, 'The AI isn’t set up on this server (OPENROUTER_API_KEY is missing in .env).');

  // Refuse up front if the whole audit could pass today's AI budget (each call is checked again when it's made).
  const aiCalls = ordered.length;
  const worst = aiCalls * worstInr(EVIDENCE_MAX + 6000, TASK_MAX_TOKENS) + (aiCalls > 1 ? worstInr(12000, SUMMARY_MAX_TOKENS) : 0);
  const spent = await spentTodayInr();
  if (spent + worst > config.ai.dailyBudgetInr) {
    throw new HttpError(429, `This audit could cost up to ₹${worst.toFixed(2)}, and Copy Desk has ₹${Math.max(0, config.ai.dailyBudgetInr - spent).toFixed(2)} of today’s ₹${config.ai.dailyBudgetInr} AI limit left. Pick fewer tasks, or try again tomorrow.`, { budget: true });
  }

  if ([...running.values()].some((j) => j.userId === user.id)) throw new HttpError(409, 'You already have an audit running. Wait for it to finish.');
  if (running.size >= MAX_JOBS) throw new HttpError(429, 'The AI is busy with other audits. Try again in a minute.');

  const r = await prisma.audit.create({
    data: { brandId: brand.id, userId: user.id, tasks: ordered, url: site.href, competitors, stage: 'Starting' },
    select: { id: true },
  });
  const stop = new AbortController();
  running.set(r.id, { userId: user.id, stop });
  runAudit({ id: r.id, user, brand, tasks: ordered, url: site.href, competitors, signal: stop.signal }).finally(() => running.delete(r.id));
  return getAudit(user, r.id);
}

// ---------- running ----------
// Every write while running is conditional on status 'working', so a stopped audit is never overwritten.
const updateRunning = (id, data) => prisma.audit.updateMany({ where: { id, status: 'working' }, data });
const setStage = (id, stage) => updateRunning(id, { stage }).catch(() => {});

// Internal links: status of each (HEAD, then GET if HEAD isn't allowed). Redirects are reported, not followed.
async function checkLinks(site, signal = null) {
  const host = new URL(site.finalUrl).hostname.replace(/^www\./, '');
  const urls = [...new Set(site.links.map((l) => l.split('#')[0]))].filter((u) => {
    try {
      const x = new URL(u);
      return x.hostname.replace(/^www\./, '') === host && !/\.(pdf|jpe?g|png|gif|webp|svg|zip|mp4)$/i.test(x.pathname);
    } catch {
      return false;
    }
  }).slice(0, LINKS_TO_CHECK);
  const out = [];
  let i = 0;
  const worker = async () => {
    while (i < urls.length && !signal?.aborted) {
      const url = urls[i++];
      try {
        if (!(await isPublicHost(new URL(url).hostname))) continue;
        const go = (method) => fetch(url, { method, redirect: 'manual', signal: AbortSignal.timeout(8000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; TSL-CopyDesk-Audit)' } });
        let r = await go('HEAD');
        if ([403, 405, 501].includes(r.status)) r = await go('GET');
        out.push({ url, status: r.status, location: r.headers.get('location') || '' });
      } catch (e) {
        out.push({ url, status: 0, error: e.name === 'TimeoutError' ? 'timed out' : 'could not connect' });
      }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  throwIfStopped(signal);
  return out;
}

const pageBlock = (p, textChars) =>
  [`## Page: ${p.url}`, `Title: ${p.title}`, p.description && `Meta description: ${p.description}`, p.headings?.length && `Headings: ${p.headings.slice(0, 20).join(' | ')}`, `Copy:\n${trim(p.text, textChars)}`]
    .filter(Boolean)
    .join('\n');

const seoFacts = (p) => ({ url: p.url, status: p.status, ...p.seo });
const techFacts = (p) => ({
  url: p.url,
  status: p.status,
  headers: p.headers,
  https: p.seo?.https,
  canonical: p.seo?.canonical,
  robots: p.seo?.robots,
  viewport: p.seo?.viewport,
  favicon: p.seo?.favicon,
  scripts: p.seo?.scripts,
  stylesheets: p.seo?.stylesheets,
});
const perfFacts = (p) => ({ url: p.url, timing: p.timing, images: p.seo?.images, imagesLazy: p.seo?.imagesLazy, scripts: p.seo?.scripts, stylesheets: p.seo?.stylesheets, compression: p.headers?.contentEncoding || 'none', cacheControl: p.headers?.cacheControl || 'none' });
const psiUrl = (u) => `https://pagespeed.web.dev/analysis?url=${encodeURIComponent(u)}`;

const avg = (xs) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);

/** Facts measured by the server, shown with each result (never from the AI). */
function metricsFor(key, d) {
  const pages = d.site.pages;
  const m = [];
  const add = (label, value) => value !== null && value !== undefined && value !== '' && m.push({ label, value: String(value) });
  add('Pages read', pages.length);
  if (key === 'seo-audit') {
    add('Titles outside 30–60 characters', pages.filter((p) => p.seo && (p.seo.titleLength < 30 || p.seo.titleLength > 60)).length);
    add('Pages without a meta description', pages.filter((p) => p.seo && !p.seo.metaDescription).length);
    add('Pages without exactly one H1', pages.filter((p) => p.seo && p.seo.h1.length !== 1).length);
    add('Images without alt text', pages.reduce((n, p) => n + (p.seo?.imagesWithoutAlt || 0), 0));
    add('Structured data types', [...new Set(pages.flatMap((p) => p.seo?.structuredData || []))].join(', ') || 'none found');
  }
  if (key === 'technical-audit') {
    const h = pages[0]?.headers || {};
    add('HTTPS', pages.every((p) => p.seo?.https) ? 'yes' : 'not on every page');
    add('HSTS header', h.hsts ? 'yes' : 'no');
    add('Compression (home)', h.contentEncoding || 'none');
    add('Links checked', d.links?.length ?? 0);
    add('Broken links (4xx/5xx/failed)', (d.links || []).filter((l) => l.status === 0 || l.status >= 400).length);
    add('Redirecting links', (d.links || []).filter((l) => l.status >= 300 && l.status < 400).length);
  }
  if (key === 'performance-audit' || key === 'page-speed') {
    if (key === 'performance-audit') {
      add('Average time to first byte', `${avg(pages.map((p) => p.timing?.ttfbMs).filter(Number.isFinite))} ms`);
      add('Average full load', `${avg(pages.map((p) => p.timing?.loadMs).filter((x) => x > 0))} ms`);
      add('Heaviest page (HTML transfer)', `${Math.max(0, ...pages.map((p) => p.timing?.transferKb || 0))} KB`);
    }
    if (d.psi?.mobile && !d.psi.mobile.error) add('PageSpeed mobile score', d.psi.mobile.score);
    if (d.psi?.desktop && !d.psi.desktop.error) add('PageSpeed desktop score', d.psi.desktop.score);
    if (d.psi?.mobile?.metrics?.lcp) add('Mobile LCP', d.psi.mobile.metrics.lcp.value);
    if (d.psi?.mobile?.metrics?.cls) add('Mobile CLS', d.psi.mobile.metrics.cls.value);
  }
  if (key === 'hero-banner') {
    const h = d.site.hero || {};
    add('Heading (H1/H2) in the first screen', h.headings?.[0]?.text || 'none found');
    add('Buttons in the first screen', h.ctas?.length ?? 0);
    add('Hero image', h.image ? `${h.image.size} shown, ${h.image.natural} file${h.image.alt ? '' : ', no alt text'}` : 'none found');
  }
  if (key === 'content-audit') add('Words on the pages read', pages.reduce((n, p) => n + (p.seo?.words || 0), 0));
  if (key === 'competitor-analysis') add('Competitor sites read', `${d.competitors.filter((c) => !c.error).length} of ${d.competitors.length}`);
  return m;
}

/** Evidence for one task, and the URLs it may cite. */
function evidenceFor(key, d) {
  const { site, brand } = d;
  const pages = site.pages;
  const brandBlock = [`# Brand: ${brand.name}`, brand.client && `Client: ${brand.client}`, `Brief:\n${trim(brand.brief, 1800) || '(no brief yet)'}`, d.guideline && `Brand guidelines:\n${trim(d.guideline, 2200)}`]
    .filter(Boolean)
    .join('\n');
  const urls = pages.map((p) => p.url);
  const json = (x) => JSON.stringify(x);
  let body;
  switch (key) {
    case 'brand-analysis':
    case 'content-audit':
    case 'blog-topics': {
      const per = Math.floor((EVIDENCE_MAX - 5000) / Math.max(1, pages.length));
      body = [brandBlock, `# The brand's website (${site.finalUrl}), ${pages.length} pages read`, `Navigation: ${site.nav.join(' | ')}`, ...pages.map((p) => pageBlock(p, per))].join('\n\n');
      break;
    }
    case 'hero-banner':
      body = [brandBlock, `# Home page: ${pages[0].url}`, `Title: ${pages[0].title}`, `Measured hero (first screen at ${site.hero?.viewport}):\n${json(site.hero)}`, pageBlock(pages[0], 4000)].join('\n\n');
      break;
    case 'seo-audit':
      body = [`# Measured on-page SEO facts for ${site.finalUrl}`, ...pages.map((p) => json(seoFacts(p))), `# Headings per page`, ...pages.map((p) => `${p.url}: ${p.headings.slice(0, 25).join(' | ')}`)].join('\n');
      break;
    case 'technical-audit':
      body = [
        `# Measured technical facts for ${site.finalUrl}`,
        ...pages.map((p) => json(techFacts(p))),
        `# Internal links checked by the server (status 0 = failed to connect; 3xx = redirect, not followed)`,
        ...(d.links || []).map((l) => `${l.status || 'FAILED'} ${l.url}${l.location ? ` → ${l.location}` : ''}${l.error ? ` (${l.error})` : ''}`),
      ].join('\n');
      urls.push(...(d.links || []).map((l) => l.url));
      break;
    case 'performance-audit':
    case 'page-speed':
      body = [
        key === 'performance-audit' && `# Measured by our server (one visit, desktop browser 1366×900; times in ms from the start of navigation)`,
        key === 'performance-audit' && pages.map((p) => json(perfFacts(p))).join('\n'),
        d.psi?.ok ? `# Google PageSpeed Insights for ${d.psi.url} (tested ${d.psi.testedAt})\nMobile: ${json(d.psi.mobile)}\nDesktop: ${json(d.psi.desktop)}` : `# PageSpeed Insights: not available (${d.psi?.mobile?.error || 'not run'})`,
      ]
        .filter(Boolean)
        .join('\n');
      if (d.psi?.ok) urls.push(psiUrl(d.psi.url));
      break;
    case 'competitor-analysis': {
      const ok = d.competitors.filter((c) => !c.error);
      const per = Math.floor((EVIDENCE_MAX - 4000) / (ok.length + 1));
      body = [
        brandBlock,
        `# The brand's home page\nMeasured hero: ${json(site.hero)}\n${pageBlock(pages[0], per - 600)}`,
        ...ok.map((c) => `# Competitor: ${c.site.hostname}\nMeasured hero: ${json(c.site.hero)}\n${pageBlock(c.site.pages[0], per - 600)}`),
        ...d.competitors.filter((c) => c.error).map((c) => `# Competitor ${c.url}: could not be read (${c.error}). Do not discuss it beyond saying so.`),
      ].join('\n\n');
      urls.push(...ok.map((c) => c.site.pages[0].url));
      break;
    }
    default:
      body = brandBlock;
  }
  return { evidence: trim(body, EVIDENCE_MAX + 6000), urls: [...new Set(urls)] };
}

const str = { type: 'string' };
const obj = (properties) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });
const arr = (items) => ({ type: 'array', items });

const RESULT_SCHEMA = obj({
  title: { type: 'string', description: 'A specific title for this result, e.g. "SEO audit of brand.com".' },
  overview: { type: 'string', description: '2–3 sentences: what was looked at and the overall verdict.' },
  findings: arr(obj({ point: str, evidence: { type: 'string', description: 'The measured fact or exact quoted copy this is based on.' }, source: { type: 'string', description: 'The URL from the evidence this comes from, exactly as written there.' } })),
  analysis: { type: 'string', description: 'Detailed analysis in 2–5 short paragraphs (plain text, paragraphs separated by a blank line).' },
  issues: arr(obj({ issue: str, severity: { type: 'string', enum: ['high', 'medium', 'low'] }, source: str })),
  recommendations: arr(obj({ action: str, why: str, priority: { type: 'string', enum: ['now', 'next', 'later'] } })),
  improvements: arr(obj({ area: str, current: { type: 'string', description: 'What is there now (quote it when it is copy).' }, suggested: { type: 'string', description: 'The improved version or approach.' } })),
  sources: arr(obj({ url: str, note: { type: 'string', description: 'What this source was used for.' } })),
  summary: { type: 'string', description: 'The output summary: 1–2 sentences with the single most important takeaway.' },
});

const SUMMARY_SCHEMA = obj({
  headline: { type: 'string', description: 'One line: the overall state of the brand online, from these results.' },
  overview: { type: 'string', description: '3–5 sentences tying the results together.' },
  priorities: arr(obj({ action: str, task: { type: 'string', description: 'Which audit task this comes from.' }, why: str })),
});

const SYSTEM = `You are a senior digital marketing, content and website auditor at The Starter Labs, a marketing agency. You write audit results for the agency's copy team.

Rules:
- Use ONLY the evidence given. Never invent numbers, scores, rankings, traffic, search volumes, reviews, competitors, products or facts.
- Every finding and issue must give in "source" the URL from the evidence it is based on, copied exactly. Only list URLs from the evidence in "sources".
- Quote copy exactly when you discuss it. Name measured values exactly as given.
- If the evidence is not enough for part of the task, say so plainly in the analysis instead of guessing.
- Be specific and practical, and concise: findings 4–8, issues ranked by impact, recommendations 3–7, improvements 3–8 (blog topic ideas: 8–12). One or two sentences per item. Keep the whole answer under about 1,500 words.
- Clear British English. Reply with the JSON object only.`;

function cleanResult(task, data, allowed) {
  const ok = new Map(allowed.map((u) => [keyOf(u), u]));
  const src = (u) => ok.get(keyOf(u)) || '';
  const findings = (data.findings || []).map((f) => ({ point: f.point, evidence: f.evidence, source: src(f.source) }));
  const issues = (data.issues || []).map((i) => ({ issue: i.issue, severity: ['high', 'medium', 'low'].includes(i.severity) ? i.severity : 'medium', source: src(i.source) }));
  let sources = (data.sources || []).filter((s) => src(s.url)).map((s) => ({ url: src(s.url), note: s.note }));
  const cited = [...findings, ...issues].map((x) => x.source).filter(Boolean);
  for (const u of cited) if (!sources.some((s) => s.url === u)) sources.push({ url: u, note: '' });
  if (!sources.length) sources = allowed.slice(0, 8).map((url) => ({ url, note: 'Read for this audit' }));
  sources = [...new Map(sources.map((s) => [s.url, s])).values()];
  return {
    title: data.title || task.label,
    overview: data.overview || '',
    findings,
    analysis: data.analysis || '',
    issues: issues.sort((a, b) => ['high', 'medium', 'low'].indexOf(a.severity) - ['high', 'medium', 'low'].indexOf(b.severity)),
    recommendations: (data.recommendations || []).map((r) => ({ action: r.action, why: r.why, priority: ['now', 'next', 'later'].includes(r.priority) ? r.priority : 'next' })),
    improvements: data.improvements || [],
    sources,
    summary: data.summary || '',
  };
}

async function runTask(task, d, signal) {
  const base = { key: task.key, label: task.label, category: task.category };
  if (task.needs.pagespeed && !d.psi?.ok) {
    return { ...base, status: 'skipped', reason: d.psi?.mobile?.error || 'PageSpeed Insights could not be run.', metrics: [] };
  }
  if (task.needs.competitors && !d.competitors.some((c) => !c.error)) {
    return { ...base, status: 'skipped', reason: `None of the competitor websites could be read: ${d.competitors.map((c) => `${c.url} (${c.error})`).join('; ')}`, metrics: [] };
  }
  const { evidence, urls } = evidenceFor(task.key, d);
  const metrics = metricsFor(task.key, d);
  try {
    const out = await completeJson({
      label: `audit:${task.key}`,
      name: 'audit_result',
      schema: RESULT_SCHEMA,
      maxTokens: TASK_MAX_TOKENS,
      signal,
      messages: [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: `Audit task: ${task.label}\n${task.brief}\n\nEVIDENCE (everything you may use):\n\n${evidence}` },
      ],
    });
    return { ...base, status: 'done', ...cleanResult(task, out.data, urls), metrics, costUsd: out.costUsd ?? null };
  } catch (e) {
    if (isStopped(e)) throw e;
    if (!e.userFacing && e.name !== 'LlmError' && e.constructor?.name !== 'LlmError') console.error('[audit] task failed', task.key, e);
    return { ...base, status: 'error', reason: e.message || 'The AI could not finish this task.', metrics };
  }
}

async function runAudit({ id, user, brand, tasks, url, competitors, signal }) {
  const started = Date.now();
  try {
    const chosen = tasks.map((k) => TASKS_BY_KEY[k]);
    await setStage(id, 'Reading the website');
    const site = await crawlSite(url, { onStage: (s) => setStage(id, s), maxPages: config.auditMaxPages, signal });
    const d = { brand, site, competitors: [], links: null, psi: null, guideline: await guidelineContext(brand.id) };

    if (tasks.includes('technical-audit')) {
      await setStage(id, 'Checking links');
      d.links = await checkLinks(site, signal);
    }
    for (const [i, c] of competitors.entries()) {
      throwIfStopped(signal);
      await setStage(id, `Reading competitor ${i + 1} of ${competitors.length}`);
      try {
        d.competitors.push({ url: c, site: await crawlSite(c, { maxPages: 1, signal }) });
      } catch (e) {
        if (isStopped(e)) throw e;
        d.competitors.push({ url: c, error: e.userFacing ? e.message : 'could not be read' });
      }
    }
    if (chosen.some((t) => t.needs.pagespeed || t.needs.pagespeedOptional)) {
      await setStage(id, 'Running PageSpeed Insights');
      d.psi = await pageSpeed(site.finalUrl, { signal });
    }

    // The AI part: a few tasks at a time; each finished result is saved straight away so the page can show it.
    const results = new Array(chosen.length);
    let next = 0;
    let finished = 0;
    await setStage(id, `Analysing (0 of ${chosen.length})`);
    const worker = async () => {
      while (next < chosen.length) {
        throwIfStopped(signal);
        const i = next++;
        results[i] = await runTask(chosen[i], d, signal);
        finished++;
        await updateRunning(id, { results: results.filter(Boolean), stage: `Analysing (${finished} of ${chosen.length})` });
      }
    };
    await Promise.all(Array.from({ length: Math.min(TASK_CONCURRENCY, chosen.length) }, worker));

    const done = results.filter((r) => r.status === 'done');
    let summary = null;
    let summaryCost = 0;
    if (done.length > 1) {
      await setStage(id, 'Writing the summary');
      try {
        const out = await completeJson({
          label: 'audit:summary',
          name: 'audit_summary',
          schema: SUMMARY_SCHEMA,
          maxTokens: SUMMARY_MAX_TOKENS,
          signal,
          messages: [
            { role: 'system', content: 'You summarise website and brand audit results for a marketing agency’s copy team. Use only the results given; do not add facts. Clear British English. JSON only.' },
            {
              role: 'user',
              content: `Brand: ${brand.name}\nWebsite: ${site.finalUrl}\n\n${done
                .map((r) => `## ${r.label}\n${r.overview}\nSummary: ${r.summary}\nTop issues:\n${r.issues.slice(0, 5).map((x) => `- (${x.severity}) ${x.issue}`).join('\n')}\nRecommendations:\n${r.recommendations.slice(0, 4).map((x) => `- (${x.priority}) ${x.action}`).join('\n')}`)
                .join('\n\n')
                .slice(0, 12000)}`,
            },
          ],
        });
        summary = out.data;
        summaryCost = out.costUsd || 0;
      } catch (e) {
        if (isStopped(e)) throw e;
        summary = null; // the task results still stand
      }
    } else if (done.length === 1) {
      summary = { headline: done[0].summary, overview: done[0].overview, priorities: done[0].recommendations.slice(0, 3).map((r) => ({ action: r.action, task: done[0].label, why: r.why })) };
    }

    const cost = results.reduce((n, r) => n + (r.costUsd || 0), summaryCost);
    const status = done.length || results.every((r) => r.status === 'skipped') ? 'done' : 'error';
    await updateRunning(id, {
      status,
      stage: null,
      results,
      summary: summary ?? Prisma.DbNull,
      costUsd: cost,
      finishedAt: new Date(),
      error: status === 'error' ? results.find((r) => r.reason)?.reason || 'The AI could not finish any task.' : null,
    });
    console.log(`[audit] ${user.email} · ${brand.name} · ${tasks.length} task(s) · ${((Date.now() - started) / 1000).toFixed(1)}s · $${cost.toFixed(4)} · ₹${inr(cost).toFixed(2)}`);
  } catch (e) {
    if (isStopped(e) || signal?.aborted) {
      console.log(`[audit] ${user.email} · ${brand.name} · stopped after ${((Date.now() - started) / 1000).toFixed(1)}s`);
      return; // stopAudit already marked it stopped
    }
    if (!e.userFacing) console.error('[audit]', brand.name, e);
    const msg = e.userFacing ? e.message : `Something went wrong: ${String(e.message || e).split('\n')[0].slice(0, 300)}`;
    await updateRunning(id, { status: 'error', stage: null, error: msg, finishedAt: new Date() }).catch(() => {});
  }
}

// For scripts/tests only (no AI): the evidence and measured-facts builders.
export const __test = { evidenceFor, metricsFor, checkLinks, cleanResult, RESULT_SCHEMA };
