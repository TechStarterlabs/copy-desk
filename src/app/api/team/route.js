import { listTeam } from '@/server/services/team.js';
import { route } from '@/server/http/route.js';

export const GET = route(async ({ user }) => listTeam(user), { auth: 'admin' });
