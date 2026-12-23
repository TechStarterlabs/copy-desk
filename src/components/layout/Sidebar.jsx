'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { CHATS_CHANGED, chatApi } from '@/lib/api.js';
import { when } from '@/lib/format.js';
import { Avatar, buttonClass, IconButton } from '@/components/ui';
import { useChatBrand } from '@/components/chat/ChatBrand.jsx';
import { useMemberBrand } from '@/components/member/MemberBrand.jsx';

// Icons copied from the CRO Audit sidebar, plus the Copy Desk section icons.
export const Icon = {
  plus: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
      <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  ),
  panel: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
      <rect x="3.5" y="4.5" width="17" height="15" rx="3.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M9.5 4.5v15" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  ),
  chevron: (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
      <path d="m9.5 6 6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  brands: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
      <rect x="3.5" y="3.5" width="7" height="7" rx="2.2" fill="none" stroke="currentColor" strokeWidth="1.9" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="2.2" fill="none" stroke="currentColor" strokeWidth="1.9" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="2.2" fill="none" stroke="currentColor" strokeWidth="1.9" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="2.2" fill="none" stroke="currentColor" strokeWidth="1.9" />
    </svg>
  ),
  chat: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
      <path d="M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v8.5A1.5 1.5 0 0 1 19 17h-8l-4.5 3.5V17H5a1.5 1.5 0 0 1-1.5-1.5V7A1.5 1.5 0 0 1 5 5.5Z" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" />
    </svg>
  ),
  trash: (
    <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden>
      <path d="M5 7h14M10 7V5h4v2m-7 0 .8 12h8.4L17 7" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  audit: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
      <rect x="5" y="4.5" width="14" height="16" rx="3" fill="none" stroke="currentColor" strokeWidth="1.9" />
      <path d="M9 4.5V3.8h6v.7M8.5 10.5l1.5 1.5 3-3M8.5 16h7" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  team: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
      <circle cx="9" cy="8.5" r="3.2" fill="none" stroke="currentColor" strokeWidth="1.9" />
      <path d="M3.5 19c.6-3 2.8-4.6 5.5-4.6s4.9 1.6 5.5 4.6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
      <path d="M15.5 5.6a3 3 0 0 1 0 5.8M17.5 14.6c1.6.6 2.6 2 3 4.4" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    </svg>
  ),
};

// Sections each role can open. The server enforces the same rule on every endpoint and admin page.
// Admins manage brands and people; members work inside the brand picked in the top bar (chat, audits, its team).
export const navFor = (effectiveRole) =>
  effectiveRole === 'admin'
    ? [
        { href: '/brands', label: 'Brands', icon: Icon.brands, hint: 'All brands, assignments and guidelines' },
        { href: '/chats', label: 'Chat', icon: Icon.chat, hint: 'Ask the AI about a brand' },
        { href: '/team', label: 'Team', icon: Icon.team, hint: 'People and brand assignments' },
      ]
    : [
        { href: '/chats', label: 'Chat', icon: Icon.chat, hint: 'Write with the AI for this brand' },
        { href: '/audits', label: 'Audit checklist', icon: Icon.audit, hint: 'Pick what the AI should audit' },
        { href: '/team', label: 'Team', icon: Icon.team, hint: 'Who’s on this brand' },
      ];

const isActive = (pathname, href) => pathname === href || pathname.startsWith(`${href}/`);

// Left sidebar (same frame as the CRO Audit history sidebar): collapse toggle + "New chat", the sections this person
// can open, then their recent conversations. Collapses to a slim rail of icons.
export default function Sidebar({ user, pathname, collapsed, onToggle, onNavigate }) {
  const nav = navFor(user.effectiveRole);
  return (
    <aside className={`sidebar ${collapsed ? 'is-collapsed' : ''}`} aria-label="Navigation">
      <div className="side-top">
        <IconButton onClick={onToggle} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!collapsed} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
          {Icon.panel}
        </IconButton>
        <Link className={buttonClass({ variant: 'primary', className: 'side-new' })} href="/chats" onClick={onNavigate} title="Start a new chat">
          {Icon.plus}
          <span className="side-label">New chat</span>
        </Link>
      </div>

      <nav className="side-nav" aria-label="Sections">
        {nav.map((n) => {
          const active = isActive(pathname, n.href);
          return (
            <Link key={n.href} href={n.href} onClick={onNavigate} className={`hist-item nav-item ${active ? 'is-active' : ''}`} aria-current={active ? 'page' : undefined} title={collapsed ? n.label : n.hint}>
              <span className="hist-initial" aria-hidden>
                {n.icon}
              </span>
              <span className="hist-body side-label">
                <span className="hist-host">{n.label}</span>
                <span className="hist-meta">{n.hint}</span>
              </span>
              <span className="hist-end side-label">
                <span className="hist-chevron" aria-hidden>
                  {Icon.chevron}
                </span>
              </span>
            </Link>
          );
        })}
      </nav>

      <ChatHistory user={user} pathname={pathname} collapsed={collapsed} onNavigate={onNavigate} />
    </aside>
  );
}

// "Your chats": this person's conversations, newest first (refreshed whenever a chat changes). Same item and
// delete-confirm pattern as the CRO Audit history. Members see only the chats of the brand picked in the top bar.
// Admins on a brand's chat screen see everyone's conversations about that brand: title, with who held it below.
function ChatHistory({ user, pathname, collapsed, onNavigate }) {
  const router = useRouter();
  const member = useMemberBrand();
  const team = useChatBrand()?.brand; // admins only: the brand the chat screen is on
  const scoped = !member && !!team; // admin, brand-scoped: the whole team's chats about it
  const brandId = member ? member.brand?.id ?? null : scoped ? team.id : undefined; // undefined = admin's own, all brands
  const scopeKey = `${scoped ? 'team' : 'own'}:${brandId ?? ''}`;
  const [loaded, setLoaded] = useState({ key: null, chats: null }); // the list and the scope it was loaded for
  const chats = loaded.key === scopeKey ? loaded.chats : null; // never show one scope's list under another
  const setChats = useCallback((fn) => setLoaded((l) => ({ key: scopeKey, chats: typeof fn === 'function' ? fn(l.key === scopeKey ? l.chats : null) : fn })), [scopeKey]);
  const [confirming, setConfirming] = useState(null);
  const [busy, setBusy] = useState(null);

  const load = useCallback(() => {
    if (brandId === null) return setChats([]);
    (scoped ? chatApi.forBrand(brandId) : chatApi.list(brandId))
      .then((d) => setChats(d.chats))
      .catch(() => setChats((c) => c || []));
  }, [brandId, scoped, setChats]);
  useEffect(() => {
    load();
    window.addEventListener(CHATS_CHANGED, load);
    return () => window.removeEventListener(CHATS_CHANGED, load);
  }, [load, user.effectiveRole]);

  const open = (id) => {
    onNavigate?.();
    router.push(`/chats/${id}`);
  };
  const remove = async (e, c) => {
    e.stopPropagation();
    setBusy(c.id);
    try {
      await chatApi.remove(c.id);
      setChats((list) => list.filter((x) => x.id !== c.id));
      if (pathname === `/chats/${c.id}`) router.push('/chats');
    } catch {
      load();
    } finally {
      setBusy(null);
      setConfirming(null);
    }
  };

  return (
    <>
      <div className="side-head side-label">
        <span>{member?.brand ? `Chats · ${member.brand.name}` : scoped ? `Chats · ${team.name}` : 'Your chats'}</span>
      </div>
      <div className="side-list">
        {chats?.length === 0 && (
          <div className="side-empty side-label">{member || scoped ? 'No chats about this brand yet. Start one: every conversation is saved here.' : 'No chats yet. Pick a brand and start one: every conversation is saved here.'}</div>
        )}
        {chats?.map((c) => {
          const active = pathname === `/chats/${c.id}`;
          const mine = !c.owner || c.owner.id === user.id; // brand-scoped admin lists carry the owner
          const ownerName = mine ? 'You' : c.owner.name;
          return (
            <div
              key={c.id}
              role="link"
              tabIndex={0}
              className={`hist-item ${active ? 'is-active' : ''}`}
              onClick={() => open(c.id)}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget && (e.preventDefault(), open(c.id))}
              title={scoped ? `${c.title || 'New chat'} · ${ownerName}` : `${c.title} · ${c.brand.name}`}
              aria-current={active ? 'page' : undefined}
            >
              {scoped ? (
                <span className="hist-avatar" aria-hidden>
                  <Avatar user={c.owner} size={32} />
                </span>
              ) : (
                <span className="hist-initial" aria-hidden>
                  {c.brand.name.charAt(0).toUpperCase()}
                </span>
              )}
              <span className="hist-body side-label">
                <span className="hist-host">{c.title || 'New chat'}</span>
                <span className="hist-meta">
                  {scoped ? <span className="hist-owner">{ownerName}</span> : !member && <span className="hist-brand">{c.brand.name}</span>}
                  <span>{when(c.updatedAt)}</span>
                </span>
              </span>
              {!collapsed && mine && (
                <span className="hist-end">
                  <span className="hist-chevron" aria-hidden>
                    {Icon.chevron}
                  </span>
                  <span className="hist-actions">
                    {confirming === c.id ? (
                      <>
                        <button className="mini-btn danger" disabled={busy === c.id} onClick={(e) => remove(e, c)}>
                          Delete
                        </button>
                        <button className="mini-btn" onClick={(e) => (e.stopPropagation(), setConfirming(null))}>
                          Keep
                        </button>
                      </>
                    ) : (
                      <IconButton size="sm" aria-label={`Delete chat ${c.title}`} title="Delete chat" onClick={(e) => (e.stopPropagation(), setConfirming(c.id))}>
                        {Icon.trash}
                      </IconButton>
                    )}
                  </span>
                </span>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}
