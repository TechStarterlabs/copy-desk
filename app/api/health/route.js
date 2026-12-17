import { config } from '@/server/config.js';
import { route } from '@/server/http.js';

export const GET = route(async () => ({ ok: true, openrouterKey: !!config.openrouterKey, model: config.model.id }), { auth: 'none' });
