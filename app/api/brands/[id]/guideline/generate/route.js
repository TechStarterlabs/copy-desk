import { startGuidelineJob } from '@/server/guidelines.js';
import { body, route } from '@/server/http.js';

// Start an AI job: { kind: 'website', url } | { kind: 'pdf' } | { kind: 'brief' }. Poll GET .../guideline for progress.
export const POST = route(async ({ req, user, params }) => {
  const b = await body(req);
  return { guideline: await startGuidelineJob(user, params.id, { kind: b.kind, url: b.url }) };
}, { auth: 'admin' });
