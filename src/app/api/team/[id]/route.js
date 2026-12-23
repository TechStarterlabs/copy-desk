import { removePerson, updatePerson } from '@/server/services/team.js';
import { body, route } from '@/server/http/route.js';

// Change someone's { name, designation, role }.
export const PATCH = route(async ({ req, user, params }) => updatePerson(user, params.id, await body(req)), { auth: 'admin' });

// Remove someone: signed out and no longer able to sign in; their data is kept.
export const DELETE = route(async ({ user, params }) => removePerson(user, params.id), { auth: 'admin' });
