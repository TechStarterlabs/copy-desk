// Node-only start-up, loaded by src/instrumentation.js: tidy up the database and sync src/server/auth/allowlist.js into users.
// Same behaviour as the CRO Audit tool's server/index.js: no database, no server.
import { ready } from '@/server/db/bootstrap.js';
import { config } from '@/server/config.js';

try {
  await ready();
} catch (e) {
  console.error(`✖  PostgreSQL is not ready (${config.databaseUrl.replace(/\/\/[^@/]*@/, '//***@')}): ${e.message}`);
  if (!/db:migrate/.test(e.message)) console.error('   Start PostgreSQL and create the database (createdb tsl_copy), or set DATABASE_URL in .env.');
  process.exit(1);
}
if (!config.googleClientId) console.warn('⚠  GOOGLE_CLIENT_ID is not set — nobody can sign in until it is added to .env');
if (!config.openrouterKey) console.warn('⚠  OPENROUTER_API_KEY is not set — the chat will fail until it is added to .env');
else if (!/^sk-or-v1-[0-9a-f]{64}$/.test(config.openrouterKey)) console.warn(`⚠  OPENROUTER_API_KEY doesn't look like a complete OpenRouter key (${config.openrouterKey.length} chars; expected 73).`);
if (!/claude-haiku/i.test(config.model.id)) console.warn(`⚠  MODEL is "${config.model.id}". Copy Desk only runs on Claude Haiku, so every AI request will be refused until MODEL is a Haiku model.`);
console.log(`AI limits · ₹${config.ai.maxInrPerCall} per request · ₹${config.ai.dailyBudgetInr} per day (India time)`);
console.log(`Copy Desk · base path "${config.basePath || '/'}" · model ${config.model.id} · sessions last ${Math.round(config.sessionMs / 36e5)}h · @${config.allowedDomain} + allowlist only`);
