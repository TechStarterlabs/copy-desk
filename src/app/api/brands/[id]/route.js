import { deleteBrand, getBrand, updateBrand } from '@/server/services/brands.js';
import { body, route } from '@/server/http/route.js';

// Members get 404 for brands they aren't assigned to, or that are no longer Active.
export const GET = route(async ({ user, params }) => ({ brand: await getBrand(user, params.id) }));
export const PATCH = route(async ({ req, user, params }) => ({ brand: await updateBrand(user, params.id, await body(req)) }), { auth: 'admin' });
export const DELETE = route(async ({ user, params }) => deleteBrand(user, params.id), { auth: 'admin' });
