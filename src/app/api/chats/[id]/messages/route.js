import { prepareTurn } from '@/server/services/chats.js';
import { body, route } from '@/server/http/route.js';

export const dynamic = 'force-dynamic';

// Send a message ({ content }) and get the reply as a stream of JSON lines (application/x-ndjson):
//   {"type":"stage","stage":"generate"|"refine"}  {"type":"delta","text":"…"}  {"type":"reset"}
//   {"type":"done","userMessage":{…},"message":{…},"title":"…"}  or  {"type":"error","error":"…"}
// Problems found before the reply starts (empty message, no access, busy chat) come back as normal JSON errors.
// If the browser goes away mid-reply, the reply still finishes and is saved.
export const POST = route(async ({ req, user, params }) => {
  const run = await prepareTurn(user, params.id, (await body(req)).content);
  const enc = new TextEncoder();
  let open = true;
  const stream = new ReadableStream({
    start(controller) {
      const emit = (event) => {
        if (!open) return;
        try {
          controller.enqueue(enc.encode(`${JSON.stringify(event)}\n`));
        } catch {
          open = false;
        }
      };
      run(emit).finally(() => {
        if (open) {
          open = false;
          try {
            controller.close();
          } catch {}
        }
      });
    },
    cancel() {
      open = false;
    },
  });
  return new Response(stream, {
    headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'X-Accel-Buffering': 'no', 'Cache-Control': 'no-store' },
  });
});
