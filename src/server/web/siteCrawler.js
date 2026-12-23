// Reads a brand's website with a real browser (Playwright/Chromium, like the CRO Audit tool's crawler) so pages built
// with JavaScript are captured. Visits the home page plus a few of the most telling pages (about, products/services…)
// and returns evidence for the AI: text, headings, the colours and fonts the site really uses (measured from computed
// styles, weighted by how much of the page they cover) and the logo.
// Every request the browser makes is checked against private/internal addresses (web/urlSafety.js).
import { throwIfStopped } from '@/server/utils/stop.js';
import { chromium } from 'playwright';
import { config } from '@/server/config.js';
import { HttpError } from '@/server/http/errors.js';
import { assertPublicUrl, isPublicHost, normalizeUrl } from '@/server/web/urlSafety.js';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const SKIP_RE =
  /\/(cart|checkout|account|login|log-in|signin|sign-in|signup|register|wp-admin|wp-login|cdn-cgi|search|wishlist|track|compare|privacy|terms|polic(y|ies)|cookie|refund|shipping|returns?|legal|disclaimer|careers?|jobs?)(\/|$|\?|-)|\.(pdf|jpe?g|png|gif|webp|svg|zip|mp4|mp3|xml|json|txt|css|js)(\?|$)/i;
const TOTAL_MS = 120000;

// ---------- runs inside the page ----------
/* eslint-disable no-undef */
function extractPage(maxText) {
  const abs = (u) => {
    try {
      return new URL(u, location.href).href;
    } catch {
      return null;
    }
  };
  const meta = (sel) => document.querySelector(sel)?.getAttribute('content')?.trim() || '';
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const isVisible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const s = getComputedStyle(el);
    return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05;
  };
  const toHex = (c) => {
    const m = /^rgba?\(([^)]+)\)$/.exec(String(c).trim());
    if (!m) return null;
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    if (p.length < 3 || p.slice(0, 3).some((n) => !Number.isFinite(n))) return null;
    if (p.length >= 4 && p[3] < 0.6) return null; // mostly transparent
    return '#' + p.slice(0, 3).map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')).join('');
  };
  const add = (map, key, w) => key && w > 0 && map.set(key, (map.get(key) || 0) + w);

  const bg = new Map();
  const text = new Map();
  const accent = new Map();
  const bodyFonts = new Map();
  const headFonts = new Map();
  const vpArea = innerWidth * innerHeight;
  const els = [...document.body.querySelectorAll('*')].slice(0, 5000);
  for (const el of els) {
    if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'svg', 'path'].includes(el.tagName)) continue;
    if (!isVisible(el)) continue;
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const area = Math.min(r.width * r.height, vpArea);
    const b = toHex(s.backgroundColor);
    // Count a background only where it changes from its parent's, so nested boxes don't count twice.
    if (b && (!el.parentElement || toHex(getComputedStyle(el.parentElement).backgroundColor) !== b)) add(bg, b, area);
    const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
    if (own.length) {
      add(text, toHex(s.color), own.length);
      const fam = s.fontFamily.split(',')[0].replace(/["']/g, '').trim();
      add(/^H[1-3]$/.test(el.tagName) ? headFonts : bodyFonts, fam, own.length);
    }
    const isButton = el.tagName === 'BUTTON' || el.getAttribute('role') === 'button' || /\b(btn|button|cta)\b/i.test(el.className?.baseVal ?? el.className ?? '');
    if (isButton && b) add(accent, b, 2000 + area / 10);
    if (el.tagName === 'A' && own.length) add(accent, toHex(s.color), 200);
  }
  const top = (map, n) => [...map.entries()].sort((a, c) => c[1] - a[1]).slice(0, n);

  // Logo: an image or inline SVG in the header / home link / anything called "logo".
  // Only near the top of the page (scrolled to the top), so client/partner logos further down are never picked.
  // Most specific first: the home link in the header, then the header, then anything called "logo".
  let logo = null;
  scrollTo(0, 0);
  const nearTop = (x) => isVisible(x) && x.getBoundingClientRect().top < 220 && x.getBoundingClientRect().width >= 24;
  const groups = [
    'header a[href="/"] img, header a[href="/"] svg, nav a[href="/"] img, nav a[href="/"] svg, a[href="/"] img, a[href="/"] svg',
    'header [class*="logo" i] img, header [class*="logo" i] svg, header img[class*="logo" i], header svg[class*="logo" i], header img[alt*="logo" i]',
    '[class*="logo" i] img, img[class*="logo" i], img[alt*="logo" i], img[id*="logo" i], [class*="logo" i] svg, svg[class*="logo" i]',
    'header img, header svg, nav img',
  ];
  for (const sel of groups) {
    const el = [...document.querySelectorAll(sel)].find(nearTop);
    if (!el) continue;
    if (el.tagName === 'IMG') logo = { url: abs(el.currentSrc || el.src), alt: el.alt || '' };
    else if (el.outerHTML.length < 80000) {
      const c = el.cloneNode(true);
      c.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      if (!c.getAttribute('fill') && !c.querySelector('[fill]')) c.setAttribute('fill', getComputedStyle(el).color);
      logo = { svg: c.outerHTML };
    }
    if (logo) break;
  }
  const icon = abs(document.querySelector('link[rel~="apple-touch-icon"]')?.getAttribute('href') || '');

  // The hero: what's visible in the first screen (still scrolled to the top): headline, supporting text, buttons,
  // and the biggest image. Used by the hero banner audit.
  const inFirstScreen = (x) => {
    const r = x.getBoundingClientRect();
    return isVisible(x) && r.top < innerHeight && r.bottom > 0;
  };
  const heroHeadings = [...document.querySelectorAll('h1, h2')].filter(inFirstScreen).map((h) => ({ tag: h.tagName.toLowerCase(), text: clean(h.innerText).slice(0, 200) })).filter((h) => h.text).slice(0, 5);
  const heroText = [...document.querySelectorAll('p, [class*="sub" i], [class*="lead" i]')].filter(inFirstScreen).map((x) => clean(x.innerText)).filter((t) => t.length > 15 && t.length < 400).slice(0, 5);
  const heroCtas = [...document.querySelectorAll('a, button, [role="button"]')]
    .filter((x) => inFirstScreen(x) && !x.closest('nav') && (x.tagName === 'BUTTON' || /\b(btn|button|cta)\b/i.test(x.className?.baseVal ?? x.className ?? '') || x.getAttribute('role') === 'button'))
    .map((x) => clean(x.innerText || x.getAttribute('aria-label')).slice(0, 60))
    .filter(Boolean)
    .slice(0, 6);
  const heroImg = [...document.querySelectorAll('img')]
    .filter(inFirstScreen)
    .map((x) => ({ x, r: x.getBoundingClientRect() }))
    .sort((a, b) => b.r.width * b.r.height - a.r.width * a.r.height)[0];
  const hero = {
    viewport: `${innerWidth}×${innerHeight}`,
    headings: heroHeadings,
    text: heroText,
    ctas: [...new Set(heroCtas)],
    image: heroImg && heroImg.r.width * heroImg.r.height > 40000 ? { src: abs(heroImg.x.currentSrc || heroImg.x.src), alt: heroImg.x.getAttribute('alt'), size: `${Math.round(heroImg.r.width)}×${Math.round(heroImg.r.height)}`, natural: `${heroImg.x.naturalWidth}×${heroImg.x.naturalHeight}`, loading: heroImg.x.getAttribute('loading') || '' } : null,
  };

  // SEO / technical facts, measured from the page as the browser sees it.
  const imgs = [...document.querySelectorAll('img')];
  const ld = [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap((x) => {
    try {
      const j = JSON.parse(x.textContent);
      const all = Array.isArray(j) ? j : j['@graph'] || [j];
      return all.map((o) => o['@type']).flat().filter(Boolean);
    } catch {
      return ['(invalid JSON-LD)'];
    }
  });
  const host = location.hostname.replace(/^www\./, '');
  const allLinks = [...document.querySelectorAll('a[href]')].map((a) => abs(a.getAttribute('href'))).filter((u) => u && /^https?:/.test(u));
  const seo = {
    title: document.title,
    titleLength: document.title.length,
    metaDescription: meta('meta[name="description"]'),
    metaDescriptionLength: meta('meta[name="description"]').length,
    canonical: document.querySelector('link[rel="canonical"]')?.href || '',
    robots: meta('meta[name="robots"]'),
    viewport: meta('meta[name="viewport"]'),
    lang: document.documentElement.lang || '',
    h1: [...document.querySelectorAll('h1')].map((h) => clean(h.innerText).slice(0, 120)),
    h2Count: document.querySelectorAll('h2').length,
    images: imgs.length,
    imagesWithoutAlt: imgs.filter((x) => !x.hasAttribute('alt')).length,
    imagesEmptyAlt: imgs.filter((x) => x.getAttribute('alt') === '').length,
    imagesLazy: imgs.filter((x) => x.getAttribute('loading') === 'lazy').length,
    openGraph: { title: !!meta('meta[property="og:title"]'), description: !!meta('meta[property="og:description"]'), image: !!meta('meta[property="og:image"]') },
    twitterCard: meta('meta[name="twitter:card"]'),
    structuredData: [...new Set(ld)].slice(0, 15),
    hreflang: document.querySelectorAll('link[rel="alternate"][hreflang]').length,
    favicon: !!document.querySelector('link[rel~="icon"]'),
    internalLinks: allLinks.filter((u) => new URL(u).hostname.replace(/^www\./, '') === host).length,
    externalLinks: allLinks.filter((u) => new URL(u).hostname.replace(/^www\./, '') !== host).length,
    words: String(document.body.innerText || '').split(/\s+/).filter(Boolean).length,
    https: location.protocol === 'https:',
    scripts: document.querySelectorAll('script[src]').length,
    stylesheets: document.querySelectorAll('link[rel="stylesheet"]').length,
  };

  const links = [...document.querySelectorAll('a[href]')]
    .slice(0, 600)
    .map((a) => ({ href: abs(a.getAttribute('href')), text: clean(a.innerText || a.getAttribute('aria-label') || '').slice(0, 80) }))
    .filter((l) => l.href && /^https?:/.test(l.href));
  const nav = [...new Set([...document.querySelectorAll('header a, nav a')].map((a) => clean(a.innerText)).filter((t) => t && t.length < 40))].slice(0, 40);
  const headings = [...document.querySelectorAll('h1, h2, h3')].map((h) => clean(h.innerText)).filter(Boolean).slice(0, 40);
  const bodyText = String(document.body.innerText || '')
    .split('\n')
    .map(clean)
    .filter(Boolean)
    .join('\n')
    .slice(0, maxText);

  return {
    url: location.href,
    title: clean(document.title),
    description: meta('meta[name="description"]'),
    siteName: meta('meta[property="og:site_name"]'),
    ogTitle: meta('meta[property="og:title"]'),
    ogDescription: meta('meta[property="og:description"]'),
    ogImage: abs(meta('meta[property="og:image"]')),
    themeColor: meta('meta[name="theme-color"]'),
    lang: document.documentElement.lang || '',
    headings,
    nav,
    text: bodyText,
    links,
    logo,
    icon,
    hero,
    seo,
    colors: { bg: top(bg, 20), text: top(text, 12), accent: top(accent, 12) },
    fonts: { body: top(bodyFonts, 6), headings: top(headFonts, 6) },
  };
}
/* eslint-enable no-undef */

// ---------- helpers ----------
const sameSite = (a, b) => a.replace(/^www\./, '') === b.replace(/^www\./, '');
function pageScore({ href, text }) {
  const p = new URL(href).pathname.toLowerCase();
  const t = `${p} ${text.toLowerCase()}`;
  let s = 0;
  if (/about|our-story|story|who-we-are|founder|mission|values|philosophy/.test(t)) s += 6;
  if (/products?|shop|collections?|services?|solutions?|what-we-do|menu|offerings?|range|catalog/.test(t)) s += 5;
  if (/brand|why-us|how-it-works|features?|ingredients|process|approach/.test(t)) s += 3;
  if (/blog|news|journal/.test(t)) s += 1;
  return s - p.split('/').filter(Boolean).length * 0.5; // prefer top-level pages
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const close = (a, b) => {
  const [x, y] = [rgb(a), rgb(b)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) < 14;
};
// Sum weights across pages, merge near-identical shades, return shares (0–100) of the total.
function mergeColors(lists, n) {
  const merged = [];
  for (const [hex, w] of lists.flat()) {
    const m = merged.find((x) => close(x.hex, hex));
    if (m) m.w += w;
    else merged.push({ hex, w });
  }
  const total = merged.reduce((t, x) => t + x.w, 0) || 1;
  return merged
    .sort((a, b) => b.w - a.w)
    .slice(0, n)
    .map((x) => ({ hex: x.hex, share: Math.round((x.w / total) * 1000) / 10 }));
}
function mergeFonts(lists, n) {
  const m = new Map();
  for (const [f, w] of lists.flat()) m.set(f, (m.get(f) || 0) + w);
  const total = [...m.values()].reduce((t, x) => t + x, 0) || 1;
  return [...m.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([family, w]) => ({ family, share: Math.round((w / total) * 1000) / 10 }));
}

async function fetchImageDataUrl(ctx, url) {
  if (!url) return null;
  try {
    if (!(await isPublicHost(new URL(url).hostname))) return null;
    const r = await ctx.request.get(url, { timeout: 12000, maxRedirects: 3 });
    const type = (r.headers()['content-type'] || '').split(';')[0].trim();
    if (!r.ok() || !/^image\/(png|jpe?g|gif|webp|svg\+xml|x-icon|vnd\.microsoft\.icon)$/.test(type)) return null;
    const buf = await r.body();
    if (buf.length > 1.5 * 1024 * 1024) return null;
    return `data:${type};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

/**
 * @param {string} rawUrl
 * @param {{ onStage?: (s: string) => void }} [opts]
 */
export async function crawlSite(rawUrl, { onStage, maxPages = config.crawlMaxPages, signal = null } = {}) {
  throwIfStopped(signal);
  const start = normalizeUrl(rawUrl);
  await assertPublicUrl(start);
  const deadline = Date.now() + TOTAL_MS;
  let browser;
  try {
    browser = await chromium.launch({ args: ['--disable-dev-shm-usage'] });
  } catch (e) {
    throw new HttpError(500, `Couldn’t start the browser that reads websites (${e.message.split('\n')[0]}). On the server, run: npx playwright install chromium`);
  }
  const onStop = () => browser.close().catch(() => {}); // a stop closes the browser at once
  signal?.addEventListener('abort', onStop, { once: true });
  const step = (s) => {
    throwIfStopped(signal);
    onStage?.(s);
  };
  try {
    const ctx = await browser.newContext({ userAgent: UA, viewport: { width: 1366, height: 900 }, locale: 'en-US', serviceWorkers: 'block' });
    await ctx.route('**/*', async (route) => {
      const req = route.request();
      const u = req.url();
      if (u.startsWith('data:') || u.startsWith('blob:')) return route.continue();
      if (['media', 'websocket', 'eventsource'].includes(req.resourceType())) return route.abort();
      let host;
      try {
        host = new URL(u).hostname;
      } catch {
        return route.abort();
      }
      return (await isPublicHost(host)) ? route.continue() : route.abort();
    });
    const page = await ctx.newPage();
    const visit = async (url, maxText) => {
      const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {});
      await page.waitForTimeout(600);
      if (!(await isPublicHost(new URL(page.url()).hostname))) throw new HttpError(400, 'The website redirected to a private address.');
      const data = await page.evaluate(extractPage, maxText);
      const t = await page.evaluate(() => {
        const n = performance.getEntriesByType('navigation')[0];
        return n ? { ttfbMs: Math.round(n.responseStart), domContentLoadedMs: Math.round(n.domContentLoadedEventEnd), loadMs: Math.round(n.loadEventEnd), transferKb: Math.round((n.transferSize || 0) / 1024) } : null;
      });
      return { status: resp?.status() ?? 0, data: { ...data, status: resp?.status() ?? 0, timing: t, headers: { server: resp?.headers()['server'] || '', cacheControl: resp?.headers()['cache-control'] || '', hsts: !!resp?.headers()['strict-transport-security'], contentEncoding: resp?.headers()['content-encoding'] || '' } } };
    };

    step('Opening the website');
    let home;
    try {
      home = await visit(start.href, 14000);
    } catch (e) {
      throwIfStopped(signal);
      if (e instanceof HttpError) throw e;
      throw new HttpError(400, `Couldn’t open ${start.hostname} (${e.message.split('\n')[0].replace(/^page\.goto: /, '')}). Check the address, or upload a PDF instead.`, { field: 'url' });
    }
    if (home.status >= 400) throw new HttpError(400, `${start.hostname} answered with an error (HTTP ${home.status}). Check the address, or upload a PDF instead.`, { field: 'url' });
    if (home.data.text.length < 80) throw new HttpError(400, `${start.hostname} has almost no readable text (it may block automated visits). Upload a PDF or write notes instead.`, { field: 'url' });

    const origin = new URL(home.data.url);
    const seen = new Set([origin.href.replace(/\/$/, '')]);
    const candidates = [];
    for (const l of home.data.links) {
      const u = new URL(l.href);
      u.hash = '';
      u.search = '';
      const key = u.href.replace(/\/$/, '');
      if (!sameSite(u.hostname, origin.hostname) || SKIP_RE.test(u.pathname) || seen.has(key)) continue;
      seen.add(key);
      candidates.push({ href: u.href, text: l.text, score: pageScore({ href: u.href, text: l.text }) });
    }
    const picks = candidates
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.max(0, maxPages - 1));

    const pages = [home.data];
    for (const [i, p] of picks.entries()) {
      if (Date.now() > deadline - 25000) break;
      step(`Reading page ${i + 2} of ${picks.length + 1}`);
      try {
        const r = await visit(p.href, 6000);
        if (r.status < 400 && r.data.text.length > 50) pages.push(r.data);
      } catch {}
    }

    step('Collecting the logo');
    const h = home.data;
    let logo = null;
    if (h.logo?.svg) logo = { dataUrl: `data:image/svg+xml;base64,${Buffer.from(h.logo.svg).toString('base64')}`, from: 'inline svg' };
    for (const u of [h.logo?.url, h.icon]) {
      if (logo || !u) continue;
      const d = await fetchImageDataUrl(ctx, u);
      if (d) logo = { dataUrl: d, from: u };
    }

    const social = [...new Set(pages.flatMap((p) => p.links.map((l) => l.href)).filter((u) => /(instagram|facebook|linkedin|twitter|x)\.com|youtube\.com|tiktok\.com|pinterest\./i.test(u)))].slice(0, 10);
    return {
      url: start.href,
      finalUrl: h.url,
      hostname: origin.hostname.replace(/^www\./, ''),
      title: h.title,
      siteName: h.siteName,
      description: h.description || h.ogDescription,
      themeColor: h.themeColor,
      lang: h.lang,
      nav: h.nav,
      social,
      logo,
      pages: pages.map((p) => ({ url: p.url, title: p.title, description: p.description, headings: p.headings, text: p.text, status: p.status, timing: p.timing, headers: p.headers, seo: p.seo })),
      hero: h.hero,
      links: [...new Set(pages.flatMap((p) => p.links.map((l) => l.href)))].slice(0, 300),
      colors: {
        backgrounds: mergeColors(pages.map((p) => p.colors.bg), 10),
        text: mergeColors(pages.map((p) => p.colors.text), 6),
        accents: mergeColors(pages.map((p) => p.colors.accent), 8),
      },
      fonts: { body: mergeFonts(pages.map((p) => p.fonts.body), 4), headings: mergeFonts(pages.map((p) => p.fonts.headings), 4) },
    };
  } catch (e) {
    throwIfStopped(signal); // a closed browser fails with its own error: report the stop instead
    throw e;
  } finally {
    signal?.removeEventListener('abort', onStop);
    await browser.close().catch(() => {});
  }
}
