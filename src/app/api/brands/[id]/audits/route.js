import { listAudits, startAudit } from '@/server/services/audits.js';
import { auditCatalogue } from '@/server/catalog/audit-tasks.js';
import { body, json, route } from '@/server/http/route.js';
import { config } from '@/server/config.js';

// GET: this brand's audits (newest first) and the catalogue of audit tasks. Anyone who can see the brand.
export const GET = route(async ({ user, params }) => ({ ...(await listAudits(user, params.id)), catalogue: { ...auditCatalogue(), pagespeed: !!config.pagespeedKey } }));

// POST { tasks: [key…], url?, competitors?: [url…] } → starts an audit; poll GET /api/audits/:id for progress.
export const POST = route(async ({ req, user, params }) => {
  const b = await body(req);
  return json(await startAudit(user, params.id, { tasks: b.tasks, url: b.url, competitors: b.competitors }), { status: 202 });
});
