import { createBrand, listBrands } from '@/server/services/brands.js';
import { body, json, route } from '@/server/http/route.js';

// Admins: every brand, filtered by ?status=active|fulfilled|rejected|all (plus counts). Members: their Active brands.
export const GET = route(async ({ req, user }) => listBrands(user, { status: new URL(req.url).searchParams.get('status') || 'active' }));

export const POST = route(async ({ req, user }) => json({ brand: await createBrand(user, await body(req)) }, { status: 201 }), { auth: 'admin' });
