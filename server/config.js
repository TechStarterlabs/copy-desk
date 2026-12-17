// Server settings, read from the environment. Next.js loads .env / .env.local itself, so no dotenv here.
// Same variables and defaults as the CRO Audit tool where they overlap.
import path from 'node:path';

export const ROOT = process.cwd();

const duration = (v, d) => {
  const m = /^\s*(\d+)\s*(ms|s|m|h|d|w)?\s*$/i.exec(v || '');
  if (!m) return d;
  return Number(m[1]) * { ms: 1, s: 1e3, m: 6e4, h: 36e5, d: 864e5, w: 6048e5 }[(m[2] || 's').toLowerCase()];
};
const num = (v, d) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : d);

export const config = {
  // Serve the app under a sub-path (e.g. /copy-desk behind Nginx). Empty = served at /. next.config.js reads the
  // same variable at build time.
  basePath: (process.env.BASE_PATH || '').trim().replace(/\/+$/, '').replace(/^(?=[^/])/, '/'),
  databaseUrl: process.env.DATABASE_URL || 'postgres://localhost:5432/tsl_copy',
  databaseSsl: /^(1|true|yes|require)$/i.test(process.env.DATABASE_SSL || ''),
  // How long a sign-in lasts (JWT_EXPIRES_IN, e.g. 7d, 12h, 30m). Fixed from sign-in; then sign in again.
  sessionMs: duration(process.env.JWT_EXPIRES_IN, 7 * 86400000),
  // Google accounts must be on this Workspace domain; on top of that, only allowlisted people get in.
  allowedDomain: (process.env.ALLOWED_EMAIL_DOMAIN || 'thestarterlabs.com').trim().toLowerCase().replace(/^@/, ''),
  // "Sign in with Google" OAuth client ID. Not a secret: the browser needs it to show the button.
  googleClientId: (process.env.GOOGLE_CLIENT_ID || '').trim(),
  // Send the session cookie only over HTTPS. On by default in production.
  secureCookies: process.env.SECURE_COOKIES ? /^(1|true|yes)$/i.test(process.env.SECURE_COOKIES) : process.env.NODE_ENV === 'production',
  openrouterKey: (process.env.OPENROUTER_API_KEY || '').trim(),
  model: {
    id: process.env.MODEL || 'anthropic/claude-haiku-5.5',
    label: process.env.MODEL_LABEL || 'Claude Haiku 5.5',
    reasoning: process.env.MODEL_REASONING || '',
  },
  maxOutputTokens: num(process.env.LLM_MAX_OUTPUT_TOKENS, 8000),
  llmRequestTimeoutMs: num(process.env.LLM_REQUEST_TIMEOUT_MS, 120000),
  usdToInr: num(process.env.USD_TO_INR, 96),
  // Spending limits (server/aiBudget.js). Prices are Claude Haiku 5.5's on OpenRouter, in USD per million tokens.
  ai: {
    maxInrPerCall: num(process.env.AI_MAX_INR_PER_CALL, 6),
    dailyBudgetInr: num(process.env.AI_DAILY_BUDGET_INR, 20),
    priceInPerToken: num(process.env.MODEL_PRICE_INPUT_PER_M, 0.1) / 1e6,
    priceOutPerToken: num(process.env.MODEL_PRICE_OUTPUT_PER_M, 0.5) / 1e6,
  },
  promptsDir: path.resolve(ROOT, 'prompts'),
  // Brand guidelines: crawling a brand's website and building the PDF (Playwright/Chromium).
  allowPrivateUrls: String(process.env.ALLOW_PRIVATE_URLS).toLowerCase() === 'true', // only for local testing
  crawlMaxPages: num(process.env.CRAWL_MAX_PAGES, 6),
  guidelineMaxPdfMb: num(process.env.GUIDELINE_MAX_PDF_MB, 20),
  // Audits: Google PageSpeed Insights key (free, Google Cloud console). Without it the Page Speed task can't run.
  pagespeedKey: (process.env.PAGESPEED_API_KEY || '').trim(),
  auditMaxPages: num(process.env.AUDIT_MAX_PAGES, 6),
  isProd: process.env.NODE_ENV === 'production',
};
