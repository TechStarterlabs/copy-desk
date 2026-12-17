// Brand guidelines: one per brand (table brand_guidelines). A guideline can be
//   - an uploaded PDF (its text is read with unpdf, so the chat can use it), and/or
//   - AI-made data (server/guidelineAi.js) from the website, the uploaded PDF or the brand's notes,
//     rendered to a PDF (server/guidelinePdf.js) when there is no uploaded one.
// AI work runs as a background job in this process (one per brand, a few at a time); the page polls GET .../guideline.
// If the server restarts mid-job, migrate() marks the job as failed so it can be retried.
import { extractText, getDocumentProxy } from 'unpdf';
import { config } from './config.js';
import { one, q } from './db.js';
import { HttpError } from './auth.js';
import { getBrand } from './brands.js';
import { crawlSite } from './siteCrawler.js';
import { notesEvidence, pdfEvidence, websiteEvidence, writeGuideline } from './guidelineAi.js';
import { renderGuidelinePdf } from './guidelinePdf.js';
import { normalizeUrl, assertPublicUrl } from './urlSafety.js';
import { isStopped, throwIfStopped } from './stop.js';

const KINDS = ['website', 'pdf', 'brief'];
const MAX_JOBS = 2;
const running = (globalThis.__tslGuidelineStops ??= new Map()); // brand id → AbortController of its job

const requireAdmin = (user) => {
  if (user?.effectiveRole !== 'admin') throw new HttpError(403, 'Only admins can do this.');
};
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'brand';
export const pdfFileName = (brandName) => `${slug(brandName)}-brand-guidelines.pdf`;

const META = `brand_id, pdf IS NOT NULL AS has_pdf, pdf_name, pdf_size, pdf_origin, source_url, data IS NOT NULL AS has_data,
  (pdf IS NOT NULL AND pdf_origin = 'upload' AND coalesce(length(pdf_text), 0) < 50) AS scanned,
  job_status, job_kind, job_stage, job_error, job_started_at, updated_at`;

const toGuideline = (r) =>
  r
    ? {
        hasPdf: r.has_pdf,
        pdfName: r.pdf_name,
        pdfSize: r.pdf_size,
        pdfOrigin: r.pdf_origin, // 'upload' | 'website' | 'brief'
        sourceUrl: r.source_url,
        hasData: r.has_data,
        scanned: r.scanned, // an uploaded PDF with no readable text (probably scanned images)
        job: { status: r.job_status, kind: r.job_kind, stage: r.job_stage, error: r.job_error, startedAt: r.job_started_at },
        updatedAt: r.updated_at,
      }
    : { hasPdf: false, hasData: false, job: { status: 'idle' } };

/** Status + metadata (never the file). Anyone who can see the brand can see this. */
export async function getGuideline(user, brandId) {
  const brand = await getBrand(user, brandId);
  return toGuideline(await one(`SELECT ${META} FROM brand_guidelines WHERE brand_id = $1`, [brand.id]));
}

/** The PDF itself, for viewing or downloading. */
export async function getGuidelinePdf(user, brandId) {
  const brand = await getBrand(user, brandId);
  const r = await one('SELECT pdf, pdf_name FROM brand_guidelines WHERE brand_id = $1 AND pdf IS NOT NULL', [brand.id]);
  if (!r) throw new HttpError(404, 'This brand has no guideline PDF yet.');
  return { pdf: r.pdf, name: r.pdf_name || pdfFileName(brand.name) };
}

async function readPdfText(buf) {
  try {
    const doc = await getDocumentProxy(new Uint8Array(buf));
    const { text } = await extractText(doc, { mergePages: true });
    return String(text || '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  } catch (e) {
    throw new HttpError(400, `That PDF couldn’t be read (${String(e.message || e).split('\n')[0]}). Is it a valid, unlocked PDF?`, { field: 'pdf' });
  }
}

/** Store an uploaded guideline PDF (replaces any previous PDF, including an AI-made one). */
export async function uploadGuideline(user, brandId, file) {
  requireAdmin(user);
  const brand = await getBrand(user, brandId);
  if (!file || typeof file.arrayBuffer !== 'function') throw new HttpError(400, 'Choose a PDF to upload.', { field: 'pdf' });
  const max = config.guidelineMaxPdfMb * 1024 * 1024;
  if (file.size > max) throw new HttpError(413, `That PDF is too big (max ${config.guidelineMaxPdfMb} MB).`, { field: 'pdf' });
  const buf = Buffer.from(await file.arrayBuffer());
  if (buf.length < 5 || buf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new HttpError(400, 'That file isn’t a PDF.', { field: 'pdf' });
  const text = await readPdfText(buf);
  const name = String(file.name || 'guidelines.pdf').replace(/[\r\n"\\/]/g, '').slice(0, 160) || 'guidelines.pdf';
  const r = await one(
    `INSERT INTO brand_guidelines (brand_id, pdf, pdf_name, pdf_size, pdf_origin, pdf_text, source_url, data, updated_by, updated_at)
       VALUES ($1, $2, $3, $4, 'upload', $5, NULL, NULL, $6, now())
     ON CONFLICT (brand_id) DO UPDATE SET pdf = $2, pdf_name = $3, pdf_size = $4, pdf_origin = 'upload', pdf_text = $5,
       source_url = NULL, data = NULL, updated_by = $6, updated_at = now(), job_error = NULL,
       job_status = CASE WHEN brand_guidelines.job_status = 'error' THEN 'idle' ELSE brand_guidelines.job_status END
     WHERE brand_guidelines.job_status <> 'working'
     RETURNING brand_id`,
    [brand.id, buf, name, buf.length, text, user.id],
  );
  if (!r) throw new HttpError(409, 'The AI is still working on this brand’s guidelines. Wait for it to finish, then upload.');
  return getGuideline(user, brand.id);
}

export async function removeGuideline(user, brandId) {
  requireAdmin(user);
  const brand = await getBrand(user, brandId);
  const r = await one(`DELETE FROM brand_guidelines WHERE brand_id = $1 AND job_status <> 'working' RETURNING brand_id`, [brand.id]);
  if (!r && (await one('SELECT 1 FROM brand_guidelines WHERE brand_id = $1', [brand.id]))) {
    throw new HttpError(409, 'The AI is still working on this brand’s guidelines. Wait for it to finish.');
  }
  return getGuideline(user, brand.id);
}

/**
 * Start an AI job.
 *   website: crawl the site → brief + guideline → render the PDF.
 *   pdf:     the uploaded PDF's text → brief + guideline data (the uploaded PDF stays the PDF).
 *   brief:   the brand's notes → guideline → render the PDF.
 * The brief is only written when it is empty or was itself written by the AI (a person's brief is never overwritten).
 */
export async function startGuidelineJob(user, brandId, { kind, url } = {}) {
  requireAdmin(user);
  const brand = await getBrand(user, brandId);
  if (!KINDS.includes(kind)) throw new HttpError(400, 'Unknown kind of guideline job.');
  let start = null;
  if (kind === 'website') {
    start = normalizeUrl(url);
    await assertPublicUrl(start);
  } else if (kind === 'pdf') {
    const r = await one('SELECT pdf_origin, coalesce(length(pdf_text), 0) AS n FROM brand_guidelines WHERE brand_id = $1 AND pdf IS NOT NULL', [brand.id]);
    if (!r || r.pdf_origin !== 'upload') throw new HttpError(400, 'Upload the brand’s guideline PDF first.', { field: 'pdf' });
    if (r.n < 200) throw new HttpError(400, 'That PDF has almost no readable text (it may be scanned images), so the AI can’t read it. Write notes instead.', { field: 'pdf' });
  } else if (brand.brief.trim().length < 40) {
    throw new HttpError(400, 'Write a few lines of notes about the brand first (at least a sentence or two).', { field: 'brief' });
  }
  if (running.size >= MAX_JOBS) throw new HttpError(429, 'The AI is busy with other brands’ guidelines. Try again in a minute.');

  const claimed = await one(
    `INSERT INTO brand_guidelines (brand_id, job_status, job_kind, job_stage, job_error, job_started_at, source_url, updated_by)
       VALUES ($1, 'working', $2, 'Starting', NULL, now(), $3, $4)
     ON CONFLICT (brand_id) DO UPDATE SET job_status = 'working', job_kind = $2, job_stage = 'Starting', job_error = NULL, job_started_at = now(),
       updated_by = $4
     WHERE brand_guidelines.job_status <> 'working'
     RETURNING brand_id`,
    [brand.id, kind, start?.href || null, user.id],
  );
  if (!claimed) throw new HttpError(409, 'The AI is already working on this brand’s guidelines.');
  const stop = new AbortController();
  running.set(brand.id, stop);
  runJob({ user, brand, kind, start, signal: stop.signal }).finally(() => running.get(brand.id) === stop && running.delete(brand.id));
  return getGuideline(user, brand.id);
}

/** Stop the brand's running guideline job. What the brand had before (brief, guideline, PDF) is kept. */
export async function stopGuidelineJob(user, brandId) {
  requireAdmin(user);
  const brand = await getBrand(user, brandId);
  running.get(brand.id)?.abort();
  running.delete(brand.id);
  // Also covers a job this process no longer tracks.
  await q(`UPDATE brand_guidelines SET job_status = 'idle', job_stage = NULL, job_error = NULL WHERE brand_id = $1 AND job_status = 'working'`, [brand.id]);
  return getGuideline(user, brand.id);
}

const setStage = (brandId, stage) => q(`UPDATE brand_guidelines SET job_stage = $2 WHERE brand_id = $1 AND job_status = 'working'`, [brandId, stage]).catch(() => {});

async function runJob({ user, brand, kind, start, signal }) {
  const started = Date.now();
  try {
    let evidence;
    let measuredHex = [];
    let measuredFonts = [];
    let site = null;
    if (kind === 'website') {
      site = await crawlSite(start.href, { onStage: (s) => setStage(brand.id, s), signal });
      evidence = websiteEvidence(site);
      measuredHex = [...site.colors.backgrounds, ...site.colors.text, ...site.colors.accents].map((c) => c.hex);
      measuredFonts = [...site.fonts.body, ...site.fonts.headings].map((f) => f.family);
    } else if (kind === 'pdf') {
      await setStage(brand.id, 'Reading the PDF');
      const r = await one('SELECT pdf_text, pdf_name FROM brand_guidelines WHERE brand_id = $1', [brand.id]);
      evidence = pdfEvidence(r?.pdf_text || '', r?.pdf_name || 'guidelines.pdf');
    } else {
      evidence = notesEvidence(brand.brief);
    }

    throwIfStopped(signal);
    await setStage(brand.id, kind === 'website' ? 'Understanding the brand' : 'Writing the guideline');
    const out = await writeGuideline({ brand, kind, evidence, measuredHex, measuredFonts, signal });
    const data = { guideline: out.guideline, logo: site?.logo?.dataUrl || null, generatedAt: new Date().toISOString(), model: out.model, kind };

    let pdf = null;
    if (kind !== 'pdf') {
      await setStage(brand.id, 'Designing the PDF');
      pdf = await renderGuidelinePdf({ brand, g: out.guideline, origin: kind, sourceUrl: site?.finalUrl || null, logoDataUrl: data.logo });
    }
    throwIfStopped(signal);

    const saved = await one(
      `UPDATE brand_guidelines SET data = $2, cost_usd = $3, job_status = 'idle', job_stage = NULL, job_error = NULL, updated_at = now(),
         source_url = CASE WHEN $4::text IS NOT NULL THEN $4 ELSE source_url END,
         pdf = CASE WHEN $5::bytea IS NOT NULL THEN $5 ELSE pdf END,
         pdf_name = CASE WHEN $5::bytea IS NOT NULL THEN $6 ELSE pdf_name END,
         pdf_size = CASE WHEN $5::bytea IS NOT NULL THEN $7 ELSE pdf_size END,
         pdf_origin = CASE WHEN $5::bytea IS NOT NULL THEN $8 ELSE pdf_origin END,
         pdf_text = CASE WHEN $5::bytea IS NOT NULL THEN NULL ELSE pdf_text END
       WHERE brand_id = $1 AND job_status = 'working' RETURNING brand_id`,
      [brand.id, JSON.stringify(data), out.costUsd ?? null, site?.finalUrl || null, pdf ? Buffer.from(pdf) : null, pdfFileName(brand.name), pdf?.length ?? null, kind],
    );
    if (saved && site?.finalUrl) await q(`UPDATE brands SET website = $2 WHERE id = $1 AND website = ''`, [brand.id, site.finalUrl]).catch(() => {});
    let briefWritten = false;
    if (saved && kind !== 'brief' && out.brief) {
      const r = await one(
        `UPDATE brands SET brief = $2, brief_source = 'ai', updated_at = now() WHERE id = $1 AND (brief = '' OR brief_source = 'ai') RETURNING id`,
        [brand.id, out.brief],
      );
      briefWritten = !!r;
    }
    const cost = out.costUsd;
    console.log(
      `[guideline] ${user.email} · ${brand.name} · from ${kind} · ${((Date.now() - started) / 1000).toFixed(1)}s${briefWritten ? ' · brief written' : ''}${typeof cost === 'number' ? ` · $${cost.toFixed(4)} · ₹${(cost * config.usdToInr).toFixed(2)}` : ''}`,
    );
  } catch (e) {
    if (isStopped(e) || signal?.aborted) {
      console.log(`[guideline] ${user.email} · ${brand.name} · from ${kind} · stopped after ${((Date.now() - started) / 1000).toFixed(1)}s`);
      return; // stopGuidelineJob already set the row back to idle
    }
    if (!e.userFacing) console.error('[guideline]', brand.name, kind, e);
    const msg = e.userFacing ? e.message : `Something went wrong: ${String(e.message || e).split('\n')[0].slice(0, 300)}`;
    await q(`UPDATE brand_guidelines SET job_status = 'error', job_stage = NULL, job_error = $2 WHERE brand_id = $1`, [brand.id, msg]).catch(() => {});
  }
}

const list = (title, items) => (items?.length ? [`${title}:`, ...items.map((i) => `- ${i}`)] : []);

/** What the chat model is told about the brand's guidelines ('' when there are none). */
export async function guidelineContext(brandId) {
  const r = await one('SELECT data, pdf_text, pdf_name FROM brand_guidelines WHERE brand_id = $1', [brandId]);
  const g = r?.data?.guideline;
  if (g) {
    return [
      g.tagline && `Tagline: ${g.tagline}`,
      g.overview,
      ...list('Personality', g.personality),
      g.tone?.summary && `Tone of voice: ${g.tone.summary}`,
      ...list('Tone: do', g.tone?.do),
      ...list('Tone: don’t', g.tone?.dont),
      ...list('Messaging pillars', (g.messaging?.pillars || []).map((p) => `${p.title}: ${p.detail}`)),
      ...list('Proof points', g.messaging?.proofPoints),
      ...list('Audience', g.audience),
      ...list('Words to use', g.vocabulary?.use),
      ...list('Words to avoid', g.vocabulary?.avoid),
      ...list('Example copy in this voice', (g.sampleCopy || []).map((s) => `(${s.context}) ${s.text}`)),
    ]
      .filter(Boolean)
      .join('\n');
  }
  if (r?.pdf_text) {
    const t = r.pdf_text.length > 12000 ? `${r.pdf_text.slice(0, 12000)}\n[…the rest of the document is cut]` : r.pdf_text;
    return `(Text of the brand's guideline document "${r.pdf_name}")\n${t}`;
  }
  return '';
}
