import { setUserBrands } from '@/server/brands.js';
import { body, route } from '@/server/http.js';

// Replace the brands one person is assigned to: { brandIds: [..] }.
export const PUT = route(async ({ req, user, params }) => ({ user: await setUserBrands(user, params.id, (await body(req)).brandIds) }), { auth: 'admin' });
