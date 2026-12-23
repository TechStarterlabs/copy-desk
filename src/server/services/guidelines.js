// Brand guidelines: one per brand (table brand_guidelines). A guideline can be
//   - an uploaded PDF (its text is read with unpdf, so the chat can use it), and/or
//   - AI-made data (src/server/ai/guidelineWriter.js) from the website, the uploaded PDF or the brand's notes,
//     rendered to a PDF (src/server/pdf/guidelinePdf.js) when there is no uploaded one.
// AI work runs as a background job in this process (one per brand, a few at a time); the page polls GET .../guideline.
// If the server restarts mid-job, start-up (src/server/db/bootstrap.js) marks the job as failed so it can be retried.
//
// While a job is 'working', nothing else may change the row: every write below is conditional on that.
import { extractText, getDocumentProxy } from 'unpdf';
import { notesEvidence, pdfEvidence, websiteEvidence, writeGuideline } from '@/server/ai/guidelineWriter.js';
import { requireAdmin } from '@/server/auth/roles.js';
import { config } from '@/server/config.js';
import { isUniqueViolation } from '@/server/db/errors.js';
import { Prisma, prisma } from '@/server/db/prisma.js';
import { HttpError } from '@/server/http/errors.js';
import { renderGuidelinePdf } from '@/server/pdf/guidelinePdf.js';
import { getBrand } from '@/server/services/brands.js';
import { isStopped, throwIfStopped } from '@/server/utils/stop.js';
import { crawlSite } from '@/server/web/siteCrawler.js';
import { assertPublicUrl, normalizeUrl } from '@/server/web/urlSafety.js';

const KINDS = ['website', 'pdf', 'brief'];
const MAX_JOBS = 2;
const running = (globalThis.__tslGuidelineStops ??= new Map()); // brand id → AbortController of its job
const STILL_WORKING = 'The AI is still working on this brand’s guidelines. Wait for it to finish.';

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'brand';
export const pdfFileName = (brandName) => `${slug(brandName)}-brand-guidelines.pdf`;

const notWorking = (brandId) => ({ brandId, jobStatus: { not: 'working' } });

/**
 * Write to the brand's guideline row unless a job is running on it: updates the row if there is one (and it isn't
 * working), otherwise creates it. Returns false when a job is running (nothing written).
 */
async function writeUnlessWorking(brandId, { create, update }) {
  const { count } = await prisma.brandGuideline.updateMany({ where: notWorking(brandId), data: update });
  if (count) return true;
  if (await prisma.brandGuideline.findUnique({ where: { brandId }, select: { brandId: true } })) return false; // it is working
  try {
    await prisma.brandGuideline.create({ data: { brandId, ...create } });
    return true;
  } catch (e) {
    if (isUniqueViolation(e)) return false; // someone else created it a moment ago
    throw e;
  }
}

// ---------- reading ----------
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
  // Raw SQL on purpose: it works out has_pdf / has_data / scanned in the database instead of loading the PDF, its text
  // and the guideline data into memory just to see whether they're there (this is polled while a job runs).
  const [row] = await prisma.$queryRaw`
    SELECT pdf IS NOT NULL AS has_pdf, pdf_name, pdf_size, pdf_origin, source_url, data IS NOT NULL AS has_data,
           (pdf IS NOT NULL AND pdf_origin = 'upload' AND coalesce(length(pdf_text), 0) < 50) AS scanned,
           job_status, job_kind, job_stage, job_error, job_started_at, updated_at
    FROM brand_guidelines WHERE brand_id = ${brand.id}`;
  return toGuideline(row);
}

/** The PDF itself, for viewing or downloading. */
export async function getGuidelinePdf(user, brandId) {
  const brand = await getBrand(user, brandId);
  const r = await prisma.brandGuideline.findUnique({ where: { brandId: brand.id }, select: { pdf: true, pdfName: true } });
  if (!r?.pdf) throw new HttpError(404, 'This brand has no guideline PDF yet.');
  return { pdf: Buffer.from(r.pdf), name: r.pdfName || pdfFileName(brand.name) };
}

// ---------- uploading ----------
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

  const pdf = { pdf: buf, pdfName: name, pdfSize: buf.length, pdfOrigin: 'upload', pdfText: text, sourceUrl: null, data: Prisma.DbNull, updatedById: user.id, updatedAt: new Date() };
  // A failed job's error is cleared with the new upload (a row that isn't working is idle or error → idle).
  const written = await writeUnlessWorking(brand.id, { create: pdf, update: { ...pdf, jobError: null, jobStatus: 'idle' } });
  if (!written) throw new HttpError(409, 'The AI is still working on this brand’s guidelines. Wait for it to finish, then upload.');
  return getGuideline(user, brand.id);
}

export async function removeGuideline(user, brandId) {
  requireAdmin(user);
  const brand = await getBrand(user, brandId);
  const { count } = await prisma.brandGuideline.deleteMany({ where: notWorking(brand.id) });
  if (!count && (await prisma.brandGuideline.findUnique({ where: { brandId: brand.id }, select: { brandId: true } }))) {
    throw new HttpError(409, STILL_WORKING);
  }
  return getGuideline(user, brand.id);
}

// ---------- AI jobs ----------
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
    const r = await prisma.brandGuideline.findUnique({ where: { brandId: brand.id }, select: { pdfSize: true, pdfOrigin: true, pdfText: true } });
    if (r?.pdfSize == null || r.pdfOrigin !== 'upload') throw new HttpError(400, 'Upload the brand’s guideline PDF first.', { field: 'pdf' });
    if ((r.pdfText || '').length < 200) throw new HttpError(400, 'That PDF has almost no readable text (it may be scanned images), so the AI can’t read it. Write notes instead.', { field: 'pdf' });
  } else if (brand.brief.trim().length < 40) {
    throw new HttpError(400, 'Write a few lines of notes about the brand first (at least a sentence or two).', { field: 'brief' });
  }
  if (running.size >= MAX_JOBS) throw new HttpError(429, 'The AI is busy with other brands’ guidelines. Try again in a minute.');

  const job = { jobStatus: 'working', jobKind: kind, jobStage: 'Starting', jobError: null, jobStartedAt: new Date(), updatedById: user.id };
  const claimed = await writeUnlessWorking(brand.id, { create: { ...job, sourceUrl: start?.href || null }, update: job });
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
  await prisma.brandGuideline.updateMany({ where: { brandId: brand.id, jobStatus: 'working' }, data: { jobStatus: 'idle', jobStage: null, jobError: null } });
  return getGuideline(user, brand.id);
}

const updateWorking = (brandId, data) => prisma.brandGuideline.updateMany({ where: { brandId, jobStatus: 'working' }, data });
const setStage = (brandId, stage) => updateWorking(brandId, { jobStage: stage }).catch(() => {});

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
      const r = await prisma.brandGuideline.findUnique({ where: { brandId: brand.id }, select: { pdfText: true, pdfName: true } });
      evidence = pdfEvidence(r?.pdfText || '', r?.pdfName || 'guidelines.pdf');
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

    const { count: saved } = await updateWorking(brand.id, {
      data,
      costUsd: out.costUsd ?? null,
      jobStatus: 'idle',
      jobStage: null,
      jobError: null,
      updatedAt: new Date(),
      ...(site?.finalUrl ? { sourceUrl: site.finalUrl } : {}),
      // A new AI-made PDF replaces the stored one; an uploaded PDF (kind 'pdf') stays as it is.
      ...(pdf ? { pdf: Buffer.from(pdf), pdfName: pdfFileName(brand.name), pdfSize: pdf.length, pdfOrigin: kind, pdfText: null } : {}),
    });
    if (saved && site?.finalUrl) await prisma.brand.updateMany({ where: { id: brand.id, website: '' }, data: { website: site.finalUrl } }).catch(() => {});
    let briefWritten = false;
    if (saved && kind !== 'brief' && out.brief) {
      // Only an empty brief, or one the AI wrote before, is (re)written.
      const { count } = await prisma.brand.updateMany({
        where: { id: brand.id, OR: [{ brief: '' }, { briefSource: 'ai' }] },
        data: { brief: out.brief, briefSource: 'ai', updatedAt: new Date() },
      });
      briefWritten = count > 0;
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
    await prisma.brandGuideline.updateMany({ where: { brandId: brand.id }, data: { jobStatus: 'error', jobStage: null, jobError: msg } }).catch(() => {});
  }
}

// ---------- what the chat and the audits are told ----------
const list = (title, items) => (items?.length ? [`${title}:`, ...items.map((i) => `- ${i}`)] : []);

/** What the chat model is told about the brand's guidelines ('' when there are none). */
export async function guidelineContext(brandId) {
  const r = await prisma.brandGuideline.findUnique({ where: { brandId }, select: { data: true, pdfText: true, pdfName: true } });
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
  if (r?.pdfText) {
    const t = r.pdfText.length > 12000 ? `${r.pdfText.slice(0, 12000)}\n[…the rest of the document is cut]` : r.pdfText;
    return `(Text of the brand's guideline document "${r.pdfName}")\n${t}`;
  }
  return '';
}
