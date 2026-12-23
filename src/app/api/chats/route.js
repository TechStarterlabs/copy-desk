import { createChat, listChats } from '@/server/services/chats.js';
import { body, route } from '@/server/http/route.js';

// Your chats (optionally ?brand=<id>), and starting a new one about a brand you can see ({ brandId }).
export const GET = route(async ({ req, user }) => {
  const brand = new URL(req.url).searchParams.get('brand');
  return { chats: await listChats(user, brand ? { brandId: brand } : {}) };
});
export const POST = route(async ({ req, user }) => ({ chat: await createChat(user, (await body(req)).brandId) }));
