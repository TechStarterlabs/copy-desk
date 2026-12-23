'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { asset } from '@/lib/base.js';
import { ChatBrandProvider } from '@/components/chat/ChatBrand.jsx';
import { BrandSwitcher } from '@/components/member/MemberBrand.jsx';
import Sidebar from '@/components/layout/Sidebar.jsx';
import { Badge, IconButton, ThemeToggle } from '@/components/ui';
import UserMenu from '@/components/layout/UserMenu.jsx';

const KEY = 'tsl-sidebar-collapsed'; // same key as the CRO Audit tool, so the preference carries over
const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

// The CRO Audit app frame: sticky top bar, collapsible sidebar, main column.
// Wide screens: the sidebar collapses to a rail (remembered). Narrow screens: it is a drawer, closed by default.
export default function AppShell({ user, health, onSignOut, onViewAsMember, children }) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [isNarrow, setIsNarrow] = useState(false);
  const [settled, setSettled] = useState(false); // no slide animation while restoring the saved state

  useIsoLayoutEffect(() => {
    try {
      setCollapsed(localStorage.getItem(KEY) === 'true');
    } catch {}
    const mq = window.matchMedia('(max-width: 960px)');
    const onChange = () => {
      setIsNarrow(mq.matches);
      if (!mq.matches) setDrawerOpen(false);
    };
    onChange();
    mq.addEventListener('change', onChange);
    requestAnimationFrame(() => setSettled(true));
    return () => mq.removeEventListener('change', onChange);
  }, []);
  const rail = collapsed && !isNarrow; // the slim rail is a wide-screen thing; narrow screens use the drawer

  const toggleSidebar = useCallback(() => {
    if (window.matchMedia('(max-width: 960px)').matches) return setDrawerOpen((o) => !o);
    setCollapsed((c) => {
      try {
        localStorage.setItem(KEY, String(!c));
      } catch {}
      return !c;
    });
  }, []);
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);

  return (
    <ChatBrandProvider pathname={pathname}>
    <div className={`app ${rail ? 'side-collapsed' : ''} ${drawerOpen ? 'side-open' : ''} ${settled ? '' : 'no-anim'}`}>
      <header className="topbar">
        <div className="brand">
          <IconButton className="menu-btn" onClick={toggleSidebar} aria-label="Show navigation">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
              <path d="M4 7h16M4 12h16M4 17h10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </IconButton>
          <Link className="brand-link" href={user.effectiveRole === 'admin' ? '/brands' : '/chats'} onClick={closeDrawer}>
            <span className="brand-mark logo-tile">
              <img src={asset('/brand/tsl-mark-anim.gif')} alt="" />
            </span>
            <span className="brand-text">
              <span className="brand-name">
                Copy <em>Desk</em>
              </span>
              <span className="brand-by">The Starter Labs</span>
            </span>
          </Link>
          {user.effectiveRole !== 'admin' && <BrandSwitcher />}
        </div>
        <div className="topbar-actions">
          {health && !health.openrouterKey && user.effectiveRole === 'admin' && <Badge tone="red" className="hide-narrow">AI key missing in .env</Badge>}
          {user.viewAsMember && (
            <button className="pill pill-button tone-amber view-as-pill" onClick={() => onViewAsMember(false)} title="You are seeing Copy Desk as a member. Click to go back to admin.">
              <span className="dot" />
              <span>
                Viewing as member<span className="hide-narrow"> · back to admin</span>
              </span>
            </button>
          )}
          <ThemeToggle />
          <UserMenu user={user} onSignOut={onSignOut} onViewAsMember={onViewAsMember} />
        </div>
      </header>
      <Sidebar user={user} pathname={pathname} collapsed={rail} onToggle={toggleSidebar} onNavigate={closeDrawer} />
      {drawerOpen && <div className="side-scrim" onClick={closeDrawer} aria-hidden />}
      <main className="main">
        <div className="shell">{children}</div>
      </main>
    </div>
    </ChatBrandProvider>
  );
}
