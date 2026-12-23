'use client';

import { useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, onSignedOut } from '@/lib/api.js';
import AppShell from '@/components/layout/AppShell.jsx';
import { MemberBrandProvider } from '@/components/member/MemberBrand.jsx';
import SignIn from '@/components/layout/SignIn.jsx';
import { ToastProvider, useToast } from '@/components/ui';

// The signed-in user, for any client component (effectiveRole decides what is shown; the server decides what is allowed).
const UserCtx = createContext(null);
export const useUser = () => useContext(UserCtx);


// Decides between the sign-in screen and the app (as main.jsx's Root did in the CRO Audit tool). The layout already
// knows the session from the cookie, so there is no loading flash; after sign-in/out the server components refresh.
export default function Root({ initial, children }) {
  const router = useRouter();
  const [user, setUser] = useState(initial.user);
  const [notice, setNotice] = useState(null);

  useEffect(() => setUser(initial.user), [initial.user]);

  // Any API call that finds the session gone sends the person back to sign-in.
  useEffect(
    () =>
      onSignedOut(() => {
        setUser(null);
        setNotice('Your session ended. Please sign in again.');
      }),
    [],
  );

  const onSignedIn = useCallback(
    (u) => {
      setNotice(null);
      setUser(u);
      router.refresh();
    },
    [router],
  );

  const signOut = useCallback(async () => {
    await api.logout().catch(() => {});
    window.google?.accounts?.id?.disableAutoSelect?.();
    setUser(null);
    router.refresh();
  }, [router]);

  if (!user) return <SignIn config={initial} onSignedIn={onSignedIn} notice={notice} />;
  return (
    <ToastProvider>
      <UserCtx.Provider value={user}>
        <SignedIn user={user} setUser={setUser} onSignOut={signOut}>
          {children}
        </SignedIn>
      </UserCtx.Provider>
    </ToastProvider>
  );
}

function SignedIn({ user, setUser, onSignOut, children }) {
  const router = useRouter();
  const showToast = useToast();
  const [health, setHealth] = useState(null);

  useEffect(() => {
    api.health().then(setHealth).catch(() => {});
  }, []);

  const viewAsMember = useCallback(
    async (on) => {
      try {
        const { user: u } = await api.viewAsMember(on);
        setUser(u);
        router.push(on ? '/chats' : '/brands'); // admin and member experiences start in different places
        router.refresh();
        showToast(on ? 'Viewing Copy Desk as a member' : 'Back to the admin view');
      } catch (e) {
        showToast(e.message, 'error');
      }
    },
    [router, setUser, showToast],
  );

  const shell = (
    <AppShell user={user} health={health} onSignOut={onSignOut} onViewAsMember={viewAsMember}>
      {children}
    </AppShell>
  );
  // Members work inside one selected brand (header switcher); admins don't.
  return user.effectiveRole === 'admin' ? shell : <MemberBrandProvider user={user}>{shell}</MemberBrandProvider>;
}
