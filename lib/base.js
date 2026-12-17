// The app can be served under a sub-path (e.g. https://automation.thestarterlabs.com/copy-desk/).
// next.config.js inlines BASE_PATH as NEXT_PUBLIC_BASE_PATH ("" locally, "/copy-desk" in production).
// next/link and the router add it by themselves; fetch(), <img> and window.location need asset().
export const BASE = (process.env.NEXT_PUBLIC_BASE_PATH || '').replace(/\/$/, '');
// Prefix a root-absolute path ("/api/...", "/brand/...") with the base path.
export const asset = (p) => `${BASE}${p}`;
// Strip the base path from a browser pathname, giving the app-relative route ("/", "/chats/<id>").
export const routePath = (pathname) => (BASE && pathname.startsWith(BASE) ? pathname.slice(BASE.length) : pathname) || '/';
