// BASE_PATH serves the app under a sub-path (production: /copy-desk). Unset locally, so the app runs at /.
// It is inlined at build time, so rebuild after changing it. The server reads the same variable (src/server/config.js).
const basePath = (process.env.BASE_PATH || '').trim().replace(/\/+$/, '').replace(/^(?=[^/])/, '/');

/** @type {import('next').NextConfig} */
export default {
  basePath,
  env: { NEXT_PUBLIC_BASE_PATH: basePath },
  poweredByHeader: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  turbopack: { root: import.meta.dirname },
  reactStrictMode: true,
  devIndicators: false,
  serverExternalPackages: ['pg', '@prisma/client', '@prisma/adapter-pg', 'google-auth-library', 'playwright', 'playwright-core', 'unpdf'],
  // Home is the Brands page (a real redirect, before any rendering).
  async redirects() {
    return [{ source: '/', destination: '/brands', permanent: false }];
  },
  async headers() {
    return [{ source: '/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' }, { key: 'Referrer-Policy', value: 'strict-origin' }] }];
  },
};
