import { deleteChat, getChat, renameChat } from '@/server/services/chats.js';
import { body, route } from '@/server/http/route.js';

// One of your chats (admins can also read anyone's, read-only). 404 if it isn't yours, or you can't see its brand.
export const GET = route(async ({ user, params }) => ({ chat: await getChat(user, params.id) }));
export const PATCH = route(async ({ req, user, params }) => ({ chat: await renameChat(user, params.id, (await body(req)).title) }));
export const DELETE = route(async ({ user, params }) => deleteChat(user, params.id));
