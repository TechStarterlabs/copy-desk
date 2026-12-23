// Renders a brand guideline (from ai/guidelineWriter.js) as a clean A4 PDF: an HTML template printed by Chromium.
// Cover in the brand's own colour with its logo, then overview, personality & tone, messaging, colour palette,
// typography, imagery, vocabulary, sample copy and what to confirm with the client.
// The page can only load fonts (Google Fonts, for the type specimens); everything else is inline.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { ROOT } from '@/server/config.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const font = (pkg, file) => {
  try {
    return fs.readFileSync(path.join(ROOT, 'node_modules/@fontsource-variable', pkg, 'files', file)).toString('base64');
  } catch {
    return null;
  }
};
let fontsCss = null;
const embeddedFonts = () =>
  (fontsCss ??= [
    ['Nunito', font('nunito', 'nunito-latin-wght-normal.woff2')],
    ['Quicksand', font('quicksand', 'quicksand-latin-wght-normal.woff2')],
  ]
    .filter(([, b]) => b)
    .map(([f, b]) => `@font-face{font-family:'${f}';src:url(data:font/woff2;base64,${b}) format('woff2');font-weight:300 900;font-display:block}`)
    .join('\n'));

const cssStr = (s) => `"${String(s).replace(/[\\"]/g, '\\$&').replace(/[\n\r]/g, ' ')}"`;
const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const luminance = (hex) => {
  const [r, g, b] = rgbOf(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const inkOn = (hex) => (luminance(hex) > 0.45 ? '#141b4d' : '#ffffff');
const isNeutral = (hex) => {
  const [r, g, b] = rgbOf(hex);
  return Math.max(r, g, b) - Math.min(r, g, b) < 18;
};

// The cover colour: a real (non-grey) colour, preferring one called primary/brand/accent; else the darkest; else TSL navy.
function pickAccent(colors) {
  const vivid = colors.filter((x) => !isNeutral(x.hex));
  const c =
    vivid.find((x) => /primary|brand/i.test(x.role) && !/background|text/i.test(x.role)) ||
    vivid.find((x) => /accent|primary|brand/i.test(x.role)) ||
    vivid[0] ||
    [...colors].sort((a, b) => luminance(a.hex) - luminance(b.hex))[0];
  return c?.hex || '#152169';
}
// Text in the accent colour must be readable on white: darken it until it is.
function readableOnWhite(hex) {
  let [r, g, b] = rgbOf(hex);
  const hx = () => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
  for (let i = 0; i < 20 && (1.05 / (luminance(hx()) + 0.05)) < 4.5; i++) [r, g, b] = [r * 0.88, g * 0.88, b * 0.88];
  return hx();
}
const GOOGLE_SAFE = /^[a-z0-9 ]{2,40}$/i;

const ul = (items, cls = '') => (items?.length ? `<ul class="${cls}">${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>` : '<p class="none">Not stated in the source.</p>');
const section = (title, body, kicker = '') => `<section class="sec"><header class="sec-head"><div class="kicker">${esc(kicker)}</div><h2>${esc(title)}</h2></header>${body}</section>`;

export function guidelineHtml({ brand, g, origin, sourceUrl, logoDataUrl, date = new Date() }) {
  const colors = g.colors || [];
  const accent = pickAccent(colors);
  const onAccent = inkOn(accent);
  const accentText = readableOnWhite(accent);
  // The brand's own fonts for the type specimens, from Google Fonts or Fontshare (one stylesheet per family, so a miss doesn't block the rest).
  const fams = [...new Set((g.typography || []).map((t) => t.family).filter((f) => GOOGLE_SAFE.test(f)))];
  const googleFonts = fams
    .flatMap((f) => [
      `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${encodeURIComponent(f)}:wght@400;700&display=block">`,
      `<link rel="stylesheet" href="https://api.fontshare.com/v2/css?f[]=${encodeURIComponent(f.toLowerCase().replace(/ /g, '-'))}@400,700&display=block">`,
    ])
    .join('');
  const sourceLine = { website: `its website${sourceUrl ? ` (${sourceUrl})` : ''}`, pdf: 'its guideline document', brief: 'the agency’s notes' }[origin] || 'the source material';
  const dateStr = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

  const swatches = colors.length
    ? `<div class="swatches">${colors
        .map((c) => {
          const [r, gg, b] = rgbOf(c.hex);
          return `<div class="swatch"><div class="chip" style="background:${c.hex};color:${inkOn(c.hex)}"><span>${esc(c.role)}</span></div><div class="sw-body"><strong>${esc(c.name)}</strong><div class="codes">HEX ${esc(c.hex.toUpperCase())}<br>RGB ${r}, ${gg}, ${b}</div>${c.usage ? `<p>${esc(c.usage)}</p>` : ''}</div></div>`;
        })
        .join('')}</div>`
    : '<p class="none">No colours could be confirmed from the source. Ask the client for their palette.</p>';

  const type = g.typography?.length
    ? g.typography
        .map((t) => `<div class="type"><div class="type-sample" data-family="${esc(t.family)}" style="font-family:'${esc(t.family)}', 'Nunito', sans-serif">Aa Bb Cc 123</div><div><div class="type-role">${esc(t.role)}</div><div class="type-name">${esc(t.family)}</div>${t.usage ? `<p>${esc(t.usage)}</p>` : ''}</div></div>`)
        .join('')
    : '<p class="none">No fonts could be confirmed from the source. Ask the client for their typefaces.</p>';

  const doDont = (d, n) => `<div class="cols"><div class="do"><h3>Do</h3>${ul(d)}</div><div class="dont"><h3>Don’t</h3>${ul(n)}</div></div>`;

  return `<!doctype html><html><head><meta charset="utf-8">${googleFonts}<style>
${embeddedFonts()}
@page {
  size: A4; margin: 20mm 17mm 22mm;
  @bottom-left { content: ${cssStr(`${brand.name} · Brand guidelines`)}; font: 7.5pt 'Nunito', sans-serif; color: #8a8fb0; vertical-align: middle; }
  @bottom-right { content: counter(page) " / " counter(pages); font: 7.5pt 'Nunito', sans-serif; color: #8a8fb0; vertical-align: middle; }
}
@page cover { margin: 0; @bottom-left { content: none; } @bottom-right { content: none; } }
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; font-family: 'Nunito', system-ui, sans-serif; color: #1d2142; font-size: 10.5pt; line-height: 1.55; }
h1, h2, h3, .type-name, .cover-brand { font-family: 'Quicksand', 'Nunito', sans-serif; }
.cover { page: cover; height: 297mm; width: 210mm; background: ${accent}; color: ${onAccent}; padding: 30mm 22mm 22mm; display: flex; flex-direction: column; position: relative; overflow: hidden; }
.cover::after { content: ''; position: absolute; right: -60mm; bottom: -60mm; width: 170mm; height: 170mm; border-radius: 50%; background: ${onAccent === '#ffffff' ? 'rgba(255,255,255,.08)' : 'rgba(20,27,77,.06)'}; }
.logo { width: 34mm; height: 34mm; border-radius: 9mm; background: #fff; display: grid; place-items: center; box-shadow: 0 6px 20px rgba(0,0,0,.12); margin-bottom: 18mm; }
.logo img { max-width: 76%; max-height: 76%; object-fit: contain; }
.cover-label { text-transform: uppercase; letter-spacing: .22em; font-size: 9pt; font-weight: 800; opacity: .8; }
.cover-brand { font-size: 46pt; line-height: 1.05; font-weight: 700; margin: 5mm 0 6mm; letter-spacing: -.01em; }
.cover-tag { font-size: 15pt; max-width: 140mm; opacity: .92; }
.cover-foot { margin-top: auto; font-size: 9pt; opacity: .85; position: relative; z-index: 1; }
.cover-foot strong { display: block; font-size: 10pt; }
.sec { break-inside: auto; margin: 0 0 11mm; }
.sec-head { break-inside: avoid; break-after: avoid; }
.kicker { text-transform: uppercase; letter-spacing: .18em; font-size: 7.5pt; font-weight: 800; color: ${accentText}; }
h2 { font-size: 20pt; margin: 1mm 0 4mm; color: #141b4d; break-after: avoid; }
h3 { font-size: 11.5pt; margin: 0 0 2mm; color: #141b4d; }
p { margin: 0 0 3mm; }
ul { margin: 0; padding-left: 5mm; }
li { margin: 0 0 1.5mm; }
.lead { font-size: 12.5pt; color: #2b3060; }
.grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 6mm 10mm; }
.box { background: #f6f2ec; border-radius: 5mm; padding: 5mm 6mm; break-inside: avoid; }
.cols { display: grid; grid-template-columns: 1fr 1fr; gap: 6mm; margin-top: 4mm; }
.do, .dont { border-radius: 5mm; padding: 5mm 6mm; break-inside: avoid; }
.do { background: #e4f5ec; } .do h3 { color: #17804f; }
.dont { background: #fde8e0; } .dont h3 { color: #c4401f; }
.pillars { display: grid; grid-template-columns: 1fr 1fr; gap: 5mm; }
.pillar { border-left: 3px solid ${accentText}; padding: 1mm 0 1mm 5mm; break-inside: avoid; }
.pillar strong { display: block; font-size: 11pt; margin-bottom: 1mm; color: #141b4d; }
.swatches { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6mm; }
.swatch { border-radius: 5mm; overflow: hidden; background: #fff; border: 1px solid #e8e2d8; break-inside: avoid; }
.chip { height: 30mm; display: flex; align-items: flex-end; padding: 3mm 4mm; font-size: 8pt; font-weight: 800; text-transform: uppercase; letter-spacing: .1em; }
.sw-body { padding: 3.5mm 4mm 4mm; } .sw-body strong { font-size: 10.5pt; }
.codes { font-family: ui-monospace, Menlo, monospace; font-size: 8pt; color: #5a6087; margin: 1mm 0 2mm; }
.sw-body p { font-size: 8.5pt; color: #474e7a; margin: 0; }
.type { display: grid; grid-template-columns: 62mm 1fr; gap: 8mm; align-items: center; padding: 5mm 0; border-top: 1px solid #ebe5db; break-inside: avoid; }
.type-sample { font-size: 30pt; line-height: 1.1; color: #141b4d; }
.type-sub { font-size: 7.5pt; color: #8a8fb0; margin-top: 1.5mm; font-family: 'Nunito', sans-serif; }
.type-role { text-transform: uppercase; letter-spacing: .14em; font-size: 7.5pt; font-weight: 800; color: #62678a; }
.type-name { font-size: 15pt; font-weight: 700; color: #141b4d; margin-bottom: 1mm; }
.chips { display: flex; flex-wrap: wrap; gap: 2mm; list-style: none; padding: 0; }
.chips li { background: #f0ebe3; border-radius: 99px; padding: 1mm 3.5mm; margin: 0; font-weight: 700; font-size: 9pt; }
.avoid li { background: #fde8e0; color: #9c3218; }
.quote { background: #f6f2ec; border-radius: 5mm; padding: 4.5mm 6mm; margin-bottom: 4mm; break-inside: avoid; }
.quote .ctx { font-size: 7.5pt; text-transform: uppercase; letter-spacing: .14em; font-weight: 800; color: #62678a; margin-bottom: 1mm; }
.quote .txt { font-size: 11.5pt; color: #141b4d; }
.none { color: #8a8fb0; font-style: italic; }
.gaps { background: #fff6e6; border-radius: 5mm; padding: 5mm 6mm; break-inside: avoid; }
.gaps h3 { color: #a05f00; }
.note { font-size: 8.5pt; color: #8a8fb0; border-top: 1px solid #ebe5db; padding-top: 4mm; margin-top: 8mm; }
</style></head><body>
<div class="cover">
  ${logoDataUrl ? `<div class="logo"><img src="${esc(logoDataUrl)}" alt=""></div>` : ''}
  <div class="cover-label">Brand guidelines</div>
  <div class="cover-brand">${esc(brand.name)}</div>
  ${g.tagline ? `<div class="cover-tag">${esc(g.tagline)}</div>` : ''}
  <div class="cover-foot"><strong>Prepared by The Starter Labs · Copy Desk</strong>${esc(dateStr)}${brand.client ? ` · Client: ${esc(brand.client)}` : ''}</div>
</div>

${section('Who they are', `<p class="lead">${esc(g.overview)}</p><div class="grid2"><div class="box"><h3>What they do</h3>${ul(g.offering)}</div><div class="box"><h3>What they’re best at</h3>${ul(g.strengths)}</div></div><div class="box" style="margin-top:6mm"><h3>Who it’s for</h3>${ul(g.audience)}</div>`, '01 · Overview')}
${section('Personality & tone of voice', `${ul(g.personality)}<p style="margin-top:4mm">${esc(g.tone?.summary)}</p>${doDont(g.tone?.do, g.tone?.dont)}`, '02 · Voice')}
${section('Messaging', `${g.messaging?.pillars?.length ? `<div class="pillars">${g.messaging.pillars.map((p) => `<div class="pillar"><strong>${esc(p.title)}</strong>${esc(p.detail)}</div>`).join('')}</div>` : '<p class="none">Not stated in the source.</p>'}${g.messaging?.proofPoints?.length ? `<div class="box" style="margin-top:6mm"><h3>Proof points</h3>${ul(g.messaging.proofPoints)}</div>` : ''}`, '03 · Messaging')}
${section('Colour palette', swatches, '04 · Colour')}
${section('Typography', type, '05 · Type')}
${section('Imagery', `<p>${esc(g.imagery?.style) || '<span class="none">Not stated in the source.</span>'}</p>${doDont(g.imagery?.do, g.imagery?.dont)}`, '06 · Imagery')}
${section('Vocabulary', `<div class="grid2"><div><h3>Words we use</h3>${ul(g.vocabulary?.use, 'chips')}</div><div><h3>Words we avoid</h3>${ul(g.vocabulary?.avoid, 'chips avoid')}</div></div>`, '07 · Words')}
${section('Copy in this voice', g.sampleCopy?.length ? g.sampleCopy.map((s) => `<div class="quote"><div class="ctx">${esc(s.context)}</div><div class="txt">${esc(s.text)}</div></div>`).join('') : '<p class="none">No examples.</p>', '08 · Examples')}
${g.gaps?.length ? section('To confirm with the client', `<div class="gaps"><h3>The source didn’t make these clear</h3>${ul(g.gaps)}</div>`, '09 · Open questions') : ''}
<p class="note">Generated by AI in Copy Desk from ${esc(sourceLine)} on ${esc(dateStr)}. Colours and fonts are taken only from the source; please check this guideline with the client before sharing it.</p>
</body></html>`;
}

export async function renderGuidelinePdf(input) {
  const html = guidelineHtml(input);
  const browser = await chromium.launch({ args: ['--disable-dev-shm-usage'] });
  try {
    const page = await browser.newPage();
    // Only Google Fonts may load (for the type specimens). Everything else is inline.
    await page.route('**/*', (route) => {
      const u = route.request().url();
      return /^https:\/\/(fonts\.(googleapis|gstatic)\.com|api\.fontshare\.com|cdn\.fontshare\.com)\//.test(u) || u.startsWith('data:') ? route.continue() : route.abort();
    });
    await page.setContent(html, { waitUntil: 'load', timeout: 30000 });
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    await page.evaluate(async () => {
      await document.fonts.ready;
      // A specimen whose font couldn't be loaded is shown in a stand-in font: say so.
      const loaded = new Set([...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/["']/g, '').toLowerCase()));
      for (const el of document.querySelectorAll('.type-sample[data-family]')) {
        if (!loaded.has(el.dataset.family.toLowerCase())) {
          el.style.fontFamily = "'Nunito', sans-serif";
          el.insertAdjacentHTML('beforeend', '<div class="type-sub">Preview in a stand-in font (the real font isn’t freely available)</div>');
        }
      }
    });
    return await page.pdf({
      format: 'A4',
      printBackground: true,
      preferCSSPageSize: true,
    });
  } finally {
    await browser.close().catch(() => {});
  }
}
