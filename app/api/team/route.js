import { listTeam } from '@/server/brands.js';
import { route } from '@/server/http.js';

export const GET = route(async ({ user }) => listTeam(user), { auth: 'admin' });
