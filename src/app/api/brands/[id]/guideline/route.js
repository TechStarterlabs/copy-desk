import { getGuideline, removeGuideline, uploadGuideline } from '@/server/services/guidelines.js';
import { HttpError, route } from '@/server/http/route.js';

// Status of the brand's guideline (anyone who can see the brand), upload a PDF (multipart, field "pdf"), remove it.
export const GET = route(async ({ user, params }) => ({ guideline: await getGuideline(user, params.id) }));
export const POST = route(
  async ({ req, user, params }) => {
    let form;
    try {
      form = await req.formData();
    } catch {
      throw new HttpError(400, 'Choose a PDF to upload.', { field: 'pdf' });
    }
    return { guideline: await uploadGuideline(user, params.id, form.get('pdf')) };
  },
  { auth: 'admin' },
);
export const DELETE = route(async ({ user, params }) => ({ guideline: await removeGuideline(user, params.id) }), { auth: 'admin' });
