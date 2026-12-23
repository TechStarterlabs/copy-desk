'use client';

import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api.js';
import { asset } from '@/lib/base.js';
import { loadGsi } from '@/lib/gsi.js';
import { Banner, ThemeToggle } from '@/components/ui';

const theme = () => (document.documentElement.getAttribute('data-theme') === 'dark' ? 'filled_black' : 'outline');

// Sign-in screen (copied from the CRO Audit tool, Google only). A @domain account that isn't on the Copy Desk
// allowlist gets the friendly "no access" card instead, with a way to try another account.
export default function SignIn({ config, onSignedIn, notice }) {
  const btnRef = useRef(null);
  const [error, setError] = useState(notice || null);
  const [noAccess, setNoAccess] = useState(null); // { email }
  const [busy, setBusy] = useState(false);
  const [gsiReady, setGsiReady] = useState(false);
  const domain = config.domain;

  // Render Google's own button (it handles the account picker and returns a signed ID token).
  useEffect(() => {
    if (!config.google?.clientId) return;
    let cancelled = false;
    const render = () => {
      if (!btnRef.current || !window.google?.accounts?.id) return;
      btnRef.current.innerHTML = '';
      window.google.accounts.id.renderButton(btnRef.current, {
        type: 'standard',
        theme: theme(),
        size: 'large',
        shape: 'pill',
        text: 'continue_with',
        logo_alignment: 'left',
        width: Math.min(320, btnRef.current.parentElement?.clientWidth || 320),
      });
    };
    loadGsi()
      .then(() => {
        if (cancelled) return;
        window.google.accounts.id.initialize({
          client_id: config.google.clientId,
          hd: domain, // only offer accounts on our Workspace domain (the server enforces this too)
          ux_mode: 'popup',
          auto_select: false,
          cancel_on_tap_outside: true,
          callback: async ({ credential }) => {
            setBusy(true);
            setError(null);
            setNoAccess(null);
            try {
              const { user } = await api.googleSignIn(credential);
              onSignedIn(user);
            } catch (e) {
              if (e.data?.noAccess) {
                window.google?.accounts?.id?.disableAutoSelect?.();
                setNoAccess({ email: e.data.email });
              } else setError(e.message);
              setBusy(false);
            }
          },
        });
        render();
        setGsiReady(true);
      })
      .catch((e) => !cancelled && setError(e.message));
    // Re-render the button when the theme changes so it matches light/dark.
    const mo = new MutationObserver(render);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => {
      cancelled = true;
      mo.disconnect();
    };
  }, [config.google?.clientId, domain, onSignedIn]);

  return (
    <div className="signin">
      <div className="signin-theme">
        <ThemeToggle />
      </div>
      <main className="signin-card">
        <div className="logo-tile signin-logo">
          <img src={asset('/brand/tsl-logo-anim.gif')} alt="The Starter Labs" />
        </div>
        <h1 className="signin-title">
          Copy <em>Desk</em>
        </h1>

        {noAccess ? (
          <div className="no-access" role="alert">
            <p className="no-access-msg">You don’t have access to Copy Desk. Ask your copy supervisor.</p>
            {noAccess.email && (
              <p className="muted small">
                You signed in as <strong>{noAccess.email}</strong>.
              </p>
            )}
            <p className="muted small">Wrong account? Pick a different one below.</p>
          </div>
        ) : (
          <p className="signin-sub">Sign in with your @{domain} Google account to open your brands, chats and audits.</p>
        )}

        {config.google?.clientId ? (
          <div className="signin-google" aria-busy={busy || !gsiReady}>
            <div ref={btnRef} className="gsi-slot" />
            {!gsiReady && !error && <div className="gsi-placeholder">Loading Google sign-in…</div>}
          </div>
        ) : (
          <Banner tone="error">Google sign-in isn’t set up on the server yet (GOOGLE_CLIENT_ID is missing in .env).</Banner>
        )}

        {busy && <p className="signin-status">Signing you in…</p>}
        {error && (
          <Banner tone="error" className="signin-error" role="alert">
            {error}
          </Banner>
        )}
        <p className="signin-foot">Internal tool of The Starter Labs · for the copy team only</p>
      </main>
    </div>
  );
}
