import { getGuidelinePdf } from '@/server/services/guidelines.js';
import { route } from '@/server/http/route.js';

// The guideline PDF: inline (for the viewer) or ?download=1 (as an attachment).
export const GET = route(async ({ req, user, params }) => {
  const { pdf, name } = await getGuidelinePdf(user, params.id);
  const download = new URL(req.url).searchParams.get('download') === '1';
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '');
  return new Response(pdf, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Length': String(pdf.length),
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      'X-Content-Type-Options': 'nosniff',
    },
  });
});
