'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { teamApi } from '@/lib/api.js';
import { STATUS, fullDate, when } from '@/lib/format.js';
import { Avatar, Badge, Banner, Button, buttonClass, ConfirmDialog, IconButton, Loading, PageHead, useToast } from '@/components/ui';
import { useUser } from '@/components/layout/Root.jsx';
import PersonDialog from '@/components/team/PersonDialog.jsx';

// Team (admin): everyone who can sign in, with their brands. Admins add, edit and remove people here. Brand
// assignments are managed in one place: the Brands table ("Manage brands" opens it filtered to that person).
export default function TeamView() {
  const me = useUser();
  const showToast = useToast();
  const [users, setUsers] = useState(null);
  const [domain, setDomain] = useState('');
  const [error, setError] = useState(null);
  const [query, setQuery] = useState('');
  const [dialog, setDialog] = useState(null); // { kind: 'add' | 'edit' | 'remove', person? }
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await teamApi.list();
      setUsers(data.users);
      setDomain(data.domain);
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
      <PageHead title="Team" sub="Everyone who can sign in to Copy Desk with their Google account.">
        <Button variant="primary" onClick={() => setDialog({ kind: 'add' })}>
          {Ico.plus}
          Add person
        </Button>
      </PageHead>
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
                      <span className="row-actions">
                        <Link className={buttonClass({ size: 'sm' })} href={`/brands?person=${u.id}&status=all`}>
                          Manage brands
                        </Link>
                        <IconButton size="sm" aria-label={`Edit ${u.name}`} title="Edit" onClick={() => setDialog({ kind: 'edit', person: u })}>
                          {Ico.edit}
                        </IconButton>
                        {!u.locked && u.id !== me?.id && (
                          <IconButton size="sm" aria-label={`Remove ${u.name}`} title="Remove" onClick={() => setDialog({ kind: 'remove', person: u })}>
                            {Ico.remove}
                          </IconButton>
                        )}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {(dialog?.kind === 'add' || dialog?.kind === 'edit') && (
        <PersonDialog
          person={dialog.person}
          domain={domain}
          onClose={() => setDialog(null)}
          onSaved={(saved) => {
            setDialog(null);
            showToast(dialog.kind === 'add' ? `Added ${saved.name}. They can sign in now.` : `Saved ${saved.name}`);
            load();
          }}
        />
      )}
      {dialog?.kind === 'remove' && (
        <ConfirmDialog
          title={`Remove ${dialog.person.name}?`}
          confirmLabel="Remove"
          busy={busy}
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            setBusy(true);
            try {
              await teamApi.remove(dialog.person.id);
              showToast(`Removed ${dialog.person.name}`);
              setDialog(null);
              load();
            } catch (e) {
              showToast(e.message, 'error');
            } finally {
              setBusy(false);
            }
          }}
        >
          They are signed out and can no longer sign in. Their chats and brand assignments are kept: adding them again with the
          same email brings everything back.
        </ConfirmDialog>
      )}
    </>
  );
}

const Ico = {
  plus: (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
      <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  ),
  edit: (
    <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden>
      <path d="M4 20h4L19 9l-4-4L4 16v4ZM14 6l4 4" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  remove: (
    <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden>
      <path d="M5 7h14M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
};
