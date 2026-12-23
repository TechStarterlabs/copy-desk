// The audit tasks a person can pick on a brand (they replace the old checklist). Edit this list to add, rename or
// regroup tasks; `key` is stored with each audit, so never reuse a key for a different task.
//   needs.website      the brand's website is crawled (real browser) and the task works from what it finds
//   needs.competitors  the task only runs when the person gives competitor websites (the AI never invents competitors)
//   needs.pagespeed    the task needs Google PageSpeed Insights (PAGESPEED_API_KEY); without it, it says so plainly
//   brief              what the AI is asked to do (services/audits.js adds the rules and the evidence)
export const AUDIT_CATEGORIES = [
  { key: 'brand', label: 'Brand & market' },
  { key: 'content', label: 'Content' },
  { key: 'website', label: 'Website & SEO' },
];

export const AUDIT_TASKS = [
  {
    key: 'brand-analysis',
    category: 'brand',
    label: 'Brand analysis',
    description: 'How the website presents the brand: positioning, voice and consistency with the brief and guidelines.',
    needs: { website: true },
    brief: 'Assess how the website presents the brand: positioning, value proposition, audience fit, tone of voice and how consistent the messaging is across pages. Compare it with the brand brief and guidelines when given, and point out where the site and the brief disagree.',
  },
  {
    key: 'competitor-analysis',
    category: 'brand',
    label: 'Competitor analysis',
    description: 'Compares the brand’s home page with the competitor sites you give: messaging, offers, calls to action.',
    needs: { website: true, competitors: true },
    brief: 'Compare the brand’s home page with each competitor’s home page: positioning, headline and value proposition, offers, calls to action, proof (reviews, numbers, logos) and tone. Say where the brand is stronger, where it is weaker, and what it could borrow or do differently. Only discuss the competitors in the evidence.',
  },
  {
    key: 'content-audit',
    category: 'content',
    label: 'Content audit',
    description: 'Clarity, structure and calls to action of the copy on the pages we read.',
    needs: { website: true },
    brief: 'Audit the copy on the pages read: clarity, structure and scannability (headings), benefit vs feature language, calls to action, proof and trust signals, gaps in what a visitor needs to know, and repeated or weak copy. Quote the exact copy you discuss.',
  },
  {
    key: 'hero-banner',
    category: 'content',
    label: 'Hero banner review',
    description: 'The first screen of the home page: headline, supporting line, buttons and image, with rewrites.',
    needs: { website: true },
    brief: 'Review the home page hero (what a visitor sees first): the headline, supporting text, call-to-action buttons and hero image (size, alt text, loading). Judge clarity, relevance to the audience and brand fit, then suggest improved headline, sub-line and CTA wording in the brand’s voice.',
  },
  {
    key: 'blog-topics',
    category: 'content',
    label: 'Blog topic ideas',
    description: 'Blog topics that fit what the brand sells and who it’s for, based on the site.',
    needs: { website: true },
    brief: 'Suggest 8–12 blog topics for this brand, grounded in what the site says the brand offers and who it is for. For each topic give a working title, the audience question it answers and which product/page it supports (as an improvement: area = topic title, current = the gap on the site, suggested = the angle). Do not claim search volumes or rankings: you have no keyword data.',
  },
  {
    key: 'seo-audit',
    category: 'website',
    label: 'SEO audit',
    description: 'On-page SEO of the pages we read: titles, descriptions, headings, alt text, structured data, links.',
    needs: { website: true },
    brief: 'Audit on-page SEO from the measured facts: page titles and their length, meta descriptions, H1 use, heading structure, image alt text, canonical tags, robots, Open Graph/Twitter tags, structured data, hreflang, internal linking and word count. Rank the issues by impact.',
  },
  {
    key: 'technical-audit',
    category: 'website',
    label: 'Technical audit',
    description: 'HTTPS, security and caching headers, compression, response codes and broken links we found.',
    needs: { website: true },
    brief: 'Audit the technical health from the measured facts: HTTP status codes, HTTPS and HSTS, compression, cache headers, broken internal links (checked by the server), canonical/robots setup, mobile viewport, favicon and the number of scripts/stylesheets per page. Rank the issues by impact.',
  },
  {
    key: 'performance-audit',
    category: 'website',
    label: 'Performance audit',
    description: 'Load timings our server measured on each page, plus PageSpeed scores when available.',
    needs: { website: true, pagespeedOptional: true },
    brief: 'Audit loading performance from the measured facts: time to first byte, DOM ready and full load per page, page weight, number of scripts and stylesheets, lazy-loading of images, compression and caching. When PageSpeed results are in the evidence, use them too (scores, Core Web Vitals, top opportunities). Note that the server’s timings are one visit from one place.',
  },
  {
    key: 'page-speed',
    category: 'website',
    label: 'Page speed (PageSpeed Insights)',
    description: 'Google PageSpeed Insights for mobile and desktop: scores, Core Web Vitals and fixes.',
    needs: { website: true, pagespeed: true },
    brief: 'Explain the Google PageSpeed Insights results for mobile and desktop: performance score, Core Web Vitals (LCP, CLS, INP/TBT, FCP), real-user field data when present, and the top opportunities with their estimated savings. Say what to fix first and why.',
  },
];

export const TASKS_BY_KEY = Object.fromEntries(AUDIT_TASKS.map((t) => [t.key, t]));

/** The catalogue as the browser sees it (no prompts). */
export const auditCatalogue = () => ({
  categories: AUDIT_CATEGORIES,
  tasks: AUDIT_TASKS.map(({ brief, ...t }) => t),
});
