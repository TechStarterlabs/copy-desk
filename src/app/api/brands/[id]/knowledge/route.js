import { getKnowledge, updateKnowledge } from '@/server/services/knowledge.js';
import { body, route } from '@/server/http/route.js';

// The brand's condensed knowledge and its source files (list only).
export const GET = route(async ({ user, params }) => getKnowledge(user, params.id));

// Replace the condensed knowledge: { knowledge }.
export const PUT = route(async ({ req, user, params }) => updateKnowledge(user, params.id, (await body(req)).knowledge), { auth: 'admin' });
