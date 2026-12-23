import { stopGuidelineJob } from '@/server/services/guidelines.js';
import { route } from '@/server/http/route.js';

// Stop the running guideline job (admins). The brand keeps what it had before.
export const POST = route(async ({ user, params }) => ({ guideline: await stopGuidelineJob(user, params.id) }), { auth: 'admin' });
