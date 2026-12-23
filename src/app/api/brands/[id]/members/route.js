import { setBrandMembers } from '@/server/services/brands.js';
import { body, route } from '@/server/http/route.js';

// Replace who is assigned to this brand: { userIds: [..] }.
export const PUT = route(async ({ req, user, params }) => ({ brand: await setBrandMembers(user, params.id, (await body(req)).userIds) }), { auth: 'admin' });
