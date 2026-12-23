import { stopAudit } from '@/server/services/audits.js';
import { route } from '@/server/http/route.js';

// Stop a running audit (only the person who ran it). Results finished so far are kept.
export const POST = route(async ({ user, params }) => stopAudit(user, params.id));
