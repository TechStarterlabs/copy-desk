'use client';

import { useEffect, useRef, useState } from 'react';
import { initials } from '@/lib/format.js';
import { Badge } from '@/components/ui';

// Header account button (copied from the CRO Audit tool): avatar + name, opens a menu with the email, role,
// the admin-only "View as member" switch and Sign out.
export default function UserMenu({ user, onSignOut, onViewAsMember }) {
  const [open, setOpen] = useState(false);
  const [imgOk, setImgOk] = useState(true);
  const [signingOut, setSigningOut] = useState(false);
  const [switching, setSwitching] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    const close = (e) => {
      if (e.type === 'keydown' ? e.key === 'Escape' : !ref.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  const avatar =
    user.avatarUrl && imgOk ? (
      <img className="avatar" src={user.avatarUrl} alt="" referrerPolicy="no-referrer" onError={() => setImgOk(false)} />
    ) : (
      <span className="avatar">{initials(user.name, user.email)}</span>
    );

  return (
    <div className="user-menu" ref={ref}>
      <button className="user-btn" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}>
        {avatar}
        <span className="user-name">{user.name?.split(' ')[0] || user.email}</span>
        <svg className="chev" viewBox="0 0 24 24" width="14" height="14" aria-hidden>
          <path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <div className="user-pop" role="menu">
          <div className="user-pop-id">
            {avatar}
            <div>
              <div className="user-pop-name">{user.name}</div>
              <div className="user-pop-email">{user.email}</div>
              <div className="user-pop-role">
                <Badge size="sm" className={user.role === 'admin' ? 'tone-ink' : 'tone-slate'}>{user.role === 'admin' ? 'Admin' : 'Member'}</Badge>
                {user.designation && <span className="muted small">{user.designation}</span>}
              </div>
            </div>
          </div>
          {user.role === 'admin' && (
            <button
              className="user-pop-item user-pop-switch"
              role="menuitemcheckbox"
              aria-checked={user.viewAsMember}
              disabled={switching}
              onClick={async () => {
                setSwitching(true);
                await onViewAsMember(!user.viewAsMember);
                setSwitching(false);
                setOpen(false);
              }}
            >
              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
                <path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12Z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
                <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" strokeWidth="2" />
              </svg>
              <span className="grow">View as member</span>
              <span className={`mini-switch ${user.viewAsMember ? 'on' : ''}`} aria-hidden />
            </button>
          )}
          <button
            className="user-pop-item user-pop-signout"
            role="menuitem"
            disabled={signingOut}
            onClick={async () => {
              setSigningOut(true);
              await onSignOut();
            }}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
              <path d="M15 4.5h2.5a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H15M10 16.5 14.5 12 10 7.5M14.5 12H4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {signingOut ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      )}
    </div>
  );
}
