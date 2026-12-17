import { stopReply } from '@/server/chats.js';
import { route } from '@/server/http.js';

// Stop the reply being written in this chat (its owner only). What was already shown is saved, marked as stopped.
export const POST = route(async ({ user, params }) => stopReply(user, params.id));
