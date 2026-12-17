import { listBrandChats } from '@/server/chats.js';
import { route } from '@/server/http.js';

// Admins: everyone's conversations about this brand, with who held each one (read-only; open with GET /api/chats/:id).
export const GET = route(async ({ user, params }) => listBrandChats(user, params.id), { auth: 'admin' });
