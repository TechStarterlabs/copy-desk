import { deleteAudit, getAudit } from '@/server/services/audits.js';
import { route } from '@/server/http/route.js';

// One audit with its results (anyone who can see its brand). DELETE: the person who ran it. Members only.
export const GET = route(async ({ user, params }) => getAudit(user, params.id));
export const DELETE = route(async ({ user, params }) => deleteAudit(user, params.id));
