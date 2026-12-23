import { addPerson, listTeam } from '@/server/services/team.js';
import { body, route } from '@/server/http/route.js';

export const GET = route(async ({ user }) => listTeam(user), { auth: 'admin' });

// Add someone who can sign in: { name, email, designation, role }.
export const POST = route(async ({ req, user }) => addPerson(user, await body(req)), { auth: 'admin' });
