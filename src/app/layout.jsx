import '@fontsource-variable/nunito';
import '@fontsource-variable/quicksand';
import '@/app/styles.css';
import '@/app/copy-desk.css';
import Root from '@/components/layout/Root.jsx';
import { config } from '@/server/config.js';
import { pagePublicUser } from '@/server/auth/pageUser.js';
import { asset } from '@/lib/base.js';

export const dynamic = 'force-dynamic';

// Same head as the CRO Audit tool: never indexed, and referrer strict-origin (no-referrer breaks Google sign-in;
// strict-origin sends only the origin, never the page path).
export const metadata = {
  title: 'Copy Desk · The Starter Labs',
  description: 'Brands, a brand-aware AI chat and AI audits for The Starter Labs copy team.',
  robots: { index: false, follow: false, nocache: true, noarchive: true, nosnippet: true, noimageindex: true, googleBot: { index: false, follow: false } },
  referrer: 'strict-origin',
  icons: { icon: asset('/brand/favicon.png'), apple: asset('/brand/tsl-mark.png') },
};
export const viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f3ece3' },
    { media: '(prefers-color-scheme: dark)', color: '#0d1230' },
  ],
};

// Apply the saved (or system) theme before first paint, so the page never flashes.
const themeScript = `(function(){try{var t=localStorage.getItem('tsl-theme');if(t!=='light'&&t!=='dark')t=window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.setAttribute('data-theme',t);}catch(e){document.documentElement.setAttribute('data-theme','light');}})();`;

export default async function RootLayout({ children }) {
  const user = await pagePublicUser();
  const initial = { user, domain: config.allowedDomain, google: config.googleClientId ? { clientId: config.googleClientId } : null };
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <Root initial={initial}>{children}</Root>
      </body>
    </html>
  );
}
