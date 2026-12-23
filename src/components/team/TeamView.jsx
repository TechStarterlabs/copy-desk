'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { teamApi } from '@/lib/api.js';
import { STATUS, fullDate, when } from '@/lib/format.js';
import { Avatar, Badge, Banner, buttonClass, Loading, PageHead } from '@/components/ui';

// Team (admin): read-only list of the allowlist, with each person's brands. Assignments are managed in one place:
// the Brands table ("Manage brands" opens it filtered to that person). People are added/removed in src/server/auth/allowlist.js.
export default function TeamView() {
  const [users, setUsers] = useState(null);
  const [error, setError] = useState(null);
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    try {
      setUsers((await teamApi.list()).users);
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const q = query.trim().toLowerCase();
  const shown = users?.filter((u) => !q || `${u.name} ${u.email} ${u.designation}`.toLowerCase().includes(q));

  return (
    <>
      <PageHead title="Team" sub="Everyone who can sign in to Copy Desk. To add or remove people, edit src/server/auth/allowlist.js and restart." />
      {users && (
        <div className="toolbar">
          <span className="muted small">
            {users.length} people · {users.filter((u) => u.role === 'admin').length} admins
          </span>
          <span className="toolbar-spacer" />
          <label className="search">
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
              <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="2" />
              <path d="m16 16 4 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setQuery('')} placeholder="Search people" aria-label="Search people" />
          </label>
        </div>
      )}
      {error && <Banner tone="error">Couldn’t load the team: {error}</Banner>}
      {!users && !error && <Loading />}
      {shown && (
        <section className="card team-card">
          {shown.length === 0 && <div className="empty-inline muted">No one matches “{query.trim()}”.</div>}
          {shown.length > 0 && (
            <table className="data-table team-table">
              <colgroup>
                <col className="c-person" />
                <col className="c-role" />
                <col className="c-login" />
                <col />
                <col className="c-act" />
              </colgroup>
              <thead>
                <tr>
                  <th>Person</th>
                  <th>Role</th>
                  <th>Last sign-in</th>
                  <th>Brands</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {shown.map((u) => (
                  <tr key={u.id}>
                    <td data-label="Person">
                      <span className="person">
                        <Avatar user={u} size={36} />
                        <span className="person-text">
                          <span className="people-name">{u.name}</span>
                          <span className="muted small">{u.email}</span>
                        </span>
                      </span>
                    </td>
                    <td data-label="Role">
                      <Badge size="sm" className={u.role === 'admin' ? 'tone-ink' : 'tone-slate'}>{u.role === 'admin' ? 'Admin' : 'Member'}</Badge>
                      {u.designation && <div className="muted small designation">{u.designation}</div>}
                    </td>
                    <td data-label="Last sign-in" title={fullDate(u.lastLoginAt)} className={u.lastLoginAt ? '' : 'muted'}>
                      {u.lastLoginAt ? when(u.lastLoginAt) : 'Never'}
                    </td>
                    <td data-label="Brands">
                      {u.brands.length ? (
                        <span className="chip-list">
                          {u.brands.map((b) => (
                            <Link key={b.id} href={`/brands/${b.id}`} className={`brand-chip ${b.status !== 'active' ? 'is-closed' : ''}`} title={STATUS[b.status].label}>
                              {b.name}
                              {b.status !== 'active' && <span className="brand-chip-status">{STATUS[b.status].label}</span>}
                            </Link>
                          ))}
                        </span>
                      ) : (
                        <span className="muted small">{u.role === 'admin' ? 'Sees every brand' : 'No brands yet'}</span>
                      )}
                    </td>
                    <td className="cell-act">
                      <Link className={buttonClass({ size: 'sm' })} href={`/brands?person=${u.id}&status=all`}>
                        Manage brands
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

    </>
  );
}
