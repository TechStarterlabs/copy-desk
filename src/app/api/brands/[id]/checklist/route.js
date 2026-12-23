import { addCustomItem, deleteCustomItem, getChecklist, setItemDone } from '@/server/services/checklist.js';
import { body, route } from '@/server/http/route.js';

// The brand's checklist. Anyone who can see the brand can read it, tick/untick ({ key, done }) and add custom items
// ({ label }). Deleting a custom item ({ key }) is for its creator or an admin. Every call returns the whole checklist.
export const GET = route(async ({ user, params }) => ({ checklist: await getChecklist(user, params.id) }));
export const PATCH = route(async ({ req, user, params }) => {
  const b = await body(req);
  return { checklist: await setItemDone(user, params.id, b.key, b.done) };
});
export const POST = route(async ({ req, user, params }) => ({ checklist: await addCustomItem(user, params.id, (await body(req)).label) }));
export const DELETE = route(async ({ req, user, params }) => ({ checklist: await deleteCustomItem(user, params.id, (await body(req)).key) }));
