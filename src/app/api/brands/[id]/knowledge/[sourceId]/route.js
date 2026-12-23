import { getKnowledgeSource, removeKnowledgeSource } from '@/server/services/knowledge.js';
import { route } from '@/server/http/route.js';

// One source file in full.
export const GET = route(async ({ user, params }) => getKnowledgeSource(user, params.id, params.sourceId));

// Delete one source file.
export const DELETE = route(async ({ user, params }) => removeKnowledgeSource(user, params.id, params.sourceId), { auth: 'admin' });
