'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { brandsApi, guidelinesApi, teamApi } from '@/lib/api.js';
import { STATUS, STATUSES } from '@/lib/format.js';
import AssignDialog from './AssignDialog.jsx';
import Avatar from './Avatar.jsx';
import { StatusPill } from './BrandCard.jsx';
import BrandForm from './BrandForm.jsx';
import EmptyState from './EmptyState.jsx';
import Loading from './Loading.jsx';
import { ConfirmDialog } from './Modal.jsx';
import PageHead from './PageHead.jsx';
import Select from './Select.jsx';
import StopButton from './StopButton.jsx';
import { useToast } from './Toast.jsx';

const FILTERS = [...STATUSES, 'all'];
const Ico = {
  plus: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
      <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  ),
  search: (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
      <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="m16 16 4 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  ),
  x: (
    <svg viewBox="0 0 24 24" width="12" height="12" aria-hidden>
      <path d="M7 7l10 10M17 7 7 17" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  ),
  edit: (
    <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden>
      <path d="M4.5 19.5h4l10-10-4-4-10 10v4ZM13 7l4 4" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" />
    </svg>
  ),
  trash: (
    <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden>
      <path d="M5 7h14M10 7V5h4v2m-7 0 .8 12h8.4L17 7" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  open: (
    <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden>
      <path d="m9.5 6 6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
};
const firstName = (n) => String(n || '').split(' ')[0];
// "Needs attention" (Active brands only). count: the server's total; test: the same rule for filtering the table.
const ATTENTION = [
  { key: 'unassigned', count: 'unassigned', label: 'No one assigned', hint: 'Members can’t see these yet', test: (b) => b.members.length === 0 },
  { key: 'nobrief', count: 'noBrief', label: 'No brief', hint: 'The AI has little to write from', test: (b) => !b.brief.trim() },
  { key: 'noguide', count: 'noGuidelines', label: 'No guidelines', hint: 'Upload a PDF or let the AI make one', test: (b) => !b.guideline?.hasPdf && b.guideline?.status !== 'working' },
];

function GuidelineState({ g, onStop }) {
  if (g?.status === 'working')
    return (
      <span className="row-ai-wrap">
        <span className="row-ai" title={g.stage || ''}>
          <span className="mini-spinner" aria-hidden /> AI writing guidelines{g.stage && g.stage !== 'Starting' ? ` · ${g.stage}` : '…'}
        </span>
        <StopButton onStop={onStop} className="btn-xs" title="Stop the AI. The brand keeps what it had before." />
      </span>
    );
  if (g?.status === 'error') return <span className="row-guide is-error">Guidelines failed · open to retry</span>;
  if (g?.hasPdf) return <span className="row-guide is-ok">Guidelines PDF{g.origin && g.origin !== 'upload' ? ' · by AI' : ''}</span>;
  return <span className="row-guide">No guidelines</span>;
}

// Admin Brands: overview, then one table where brands are created, edited, assigned and removed.
// Filters (status, person) live in the URL so they survive reloads and can be linked to (e.g. from Team).
export default function AdminBrands() {
  const router = useRouter();
  const params = useSearchParams();
  const filter = FILTERS.includes(params.get('status')) ? params.get('status') : 'active';
  const personId = Number(params.get('person')) || null;
  const attention = filter === 'active' ? ATTENTION.find((x) => x.key === params.get('need')) || null : null;
  const need = attention?.key || null;
  const showToast = useToast();
  const [data, setData] = useState(null); // { brands, counts }
  const [team, setTeam] = useState(null);
  const [error, setError] = useState(null);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState(null); // null | 'new' | brand
  const [deleting, setDeleting] = useState(null);
  const [assigning, setAssigning] = useState(null); // brand | { person }
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(null); // `${brandId}:${userId}` while saving

  const load = useCallback(async () => {
    try {
      const [b, t] = await Promise.all([brandsApi.list(filter), teamApi.list()]);
      setData(b);
      setTeam(t.users);
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  }, [filter]);
  useEffect(() => {
    setData(null);
    load();
  }, [load]);

  // While the AI writes a brand's guidelines, refresh so its row shows progress and then the result.
  const anyWorking = data?.brands.some((b) => b.guideline?.status === 'working');
  useEffect(() => {
    if (!anyWorking) return;
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [anyWorking, load]);

  const setParams = (next) => {
    const p = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(next)) v == null || v === '' || (k === 'status' && v === 'active') ? p.delete(k) : p.set(k, v);
    const qs = p.toString();
    router.replace(qs ? `/brands?${qs}` : '/brands', { scroll: false });
  };

  const people = useMemo(() => (team || []).filter((u) => u.role === 'member'), [team]);
  const person = team?.find((u) => u.id === personId) || null;
  const q = query.trim().toLowerCase();
  const brands = data?.brands.filter(
    (b) => (!q || `${b.name} ${b.client} ${b.members.map((m) => m.name).join(' ')}`.toLowerCase().includes(q)) && (!personId || b.members.some((m) => m.id === personId)) && (!attention || attention.test(b)),
  );
  const total = data ? STATUSES.reduce((n, s) => n + (data.counts?.[s] || 0), 0) : 0;
  const count = (f) => (f === 'all' ? total : data?.counts?.[f] ?? 0);
  const activeBrandCount = (u) => u.brands.filter((b) => b.status === 'active').length;
  const maxLoad = Math.max(1, ...(team || []).filter((u) => u.role === 'member').map(activeBrandCount));

  const replaceBrand = (b) => {
    setData((d) => ({ ...d, brands: d.brands.map((x) => (x.id === b.id ? { ...x, ...b } : x)) }));
    load(); // keeps "Needs attention" in step
  };
  const refreshTeam = async () => setTeam((await teamApi.list()).users);

  const removeMember = async (brand, m) => {
    setRemoving(`${brand.id}:${m.id}`);
    try {
      const { brand: b } = await brandsApi.setMembers(
        brand.id,
        brand.members.filter((x) => x.id !== m.id).map((x) => x.id),
      );
      replaceBrand(b);
      refreshTeam();
      showToast(`Removed ${firstName(m.name)} from ${brand.name}`);
    } catch (e) {
      showToast(e.message, 'error', null, 9000);
    } finally {
      setRemoving(null);
    }
  };

  const openPersonAssign = async (u) => {
    try {
      const { brands: all } = await brandsApi.list('all');
      setAssigning({ person: u, brands: all });
    } catch (e) {
      showToast(e.message, 'error');
    }
  };

  const confirmDelete = async () => {
    setBusy(true);
    try {
      await brandsApi.remove(deleting.id);
      showToast(`Deleted ${deleting.name}`);
      setDeleting(null);
      load();
    } catch (e) {
      showToast(e.message, 'error', null, 9000);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHead title="Brands" sub="Every brand, its brief and who’s working on it.">
        <button className="btn btn-primary" onClick={() => setEditing('new')}>
          {Ico.plus}
          New brand
        </button>
      </PageHead>

      {data && team && total > 0 && (
        <section className="admin-overview" aria-label="Overview">
          <div className="card attn-card">
            <div className="ov-head">
              <h2>Needs attention</h2>
              <span className="muted small">Active brands</span>
            </div>
            {ATTENTION.every((x) => !data.attention?.[x.count]) ? (
              <p className="attn-ok">
                <span className="attn-ok-mark" aria-hidden>
                  ✓
                </span>
                Every active brand has people, a brief and guidelines.
              </p>
            ) : (
              <div className="attn-list">
                {ATTENTION.map((x) => {
                  const n = data.attention?.[x.count] || 0;
                  return (
                    <button
                      key={x.key}
                      type="button"
                      className={`attn-item ${n ? 'has-items' : ''} ${need === x.key ? 'is-on' : ''}`}
                      disabled={!n}
                      aria-pressed={need === x.key}
                      onClick={() => setParams({ need: need === x.key ? null : x.key, status: null })}
                      title={n ? (need === x.key ? 'Show all brands' : `Show the ${n} brand${n === 1 ? '' : 's'}`) : 'Nothing to do'}
                    >
                      <span className="attn-num">{n}</span>
                      <span className="attn-text">
                        <strong>{x.label}</strong>
                        <span className="muted small">{x.hint}</span>
                      </span>
                      {n > 0 && <span className="attn-go">{Ico.open}</span>}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {people.length > 0 && (
            <div className="card load-card">
              <div className="ov-head">
                <h2>Workload</h2>
                <span className="muted small">Active brands per member · click to filter</span>
              </div>
              <ul className="load-list">
                {[...people]
                  .sort((a, b) => activeBrandCount(b) - activeBrandCount(a) || a.name.localeCompare(b.name))
                  .map((u) => {
                    const n = activeBrandCount(u);
                    return (
                      <li key={u.id}>
                        <button
                          type="button"
                          className={`load-row ${personId === u.id ? 'is-on' : ''}`}
                          onClick={() => setParams({ person: personId === u.id ? null : u.id })}
                          aria-pressed={personId === u.id}
                          title={personId === u.id ? 'Show everyone' : `${u.name}${u.designation ? ` · ${u.designation}` : ''}: show their brands`}
                        >
                          <Avatar user={u} size={26} />
                          <span className="load-name">{firstName(u.name)}</span>
                          <span className="load-track" aria-hidden>
                            <span style={{ width: `${(n / maxLoad) * 100}%` }} />
                          </span>
                          <span className={`load-n ${n ? '' : 'is-free'}`}>{n || 'Free'}</span>
                        </button>
                      </li>
                    );
                  })}
              </ul>
            </div>
          )}
        </section>
      )}

      <div className="toolbar">
        <div className="segmented" role="tablist" aria-label="Filter by status">
          {FILTERS.map((f) => (
            <button key={f} role="tab" aria-selected={filter === f} className={filter === f ? 'active' : ''} onClick={() => setParams({ status: f, need: null })}>
              {f === 'all' ? 'All' : STATUS[f].label}
              {data && <span className="seg-count">{count(f)}</span>}
            </button>
          ))}
        </div>
        <span className="toolbar-spacer" />
        {team && total > 0 && (
          <Select
            className="person-filter"
            ariaLabel="Filter by person"
            value={personId ? String(personId) : ''}
            onChange={(v) => setParams({ person: v || null })}
            searchable
            options={[
              { value: '', label: 'Everyone' },
              ...team.map((u) => ({ value: String(u.id), label: u.name, sub: `${u.role === 'admin' ? 'Admin' : u.designation || 'Member'} · ${u.brands.length} brand${u.brands.length === 1 ? '' : 's'}`, leading: <Avatar user={u} size={24} /> })),
            ]}
          />
        )}
        {total > 0 && (
          <label className="search">
            {Ico.search}
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setQuery('')} placeholder="Search brands, clients or people" aria-label="Search brands" />
          </label>
        )}
      </div>

      {person && (
        <div className="person-bar">
          <Avatar user={person} size={36} />
          <span className="person-text">
            <span className="people-name">{person.name}</span>
            <span className="muted small">
              {person.designation || (person.role === 'admin' ? 'Admin' : 'Member')} · {person.brands.length} brand{person.brands.length === 1 ? '' : 's'} assigned
              {filter !== 'all' && person.brands.some((b) => b.status !== filter) ? ` (${brands?.length ?? 0} shown here)` : ''}
            </span>
          </span>
          <span className="toolbar-spacer" />
          <button className="btn btn-sm" onClick={() => openPersonAssign(person)}>
            Add or remove brands
          </button>
          <button className="btn btn-sm btn-ghost" onClick={() => setParams({ person: null })}>
            Show everyone
          </button>
        </div>
      )}

      {attention && (
        <div className="person-bar attn-bar">
          <span className="attn-num sm">{brands?.length ?? 0}</span>
          <span className="person-text">
            <span className="people-name">Active brands · {attention.label.toLowerCase()}</span>
            <span className="muted small">{attention.hint}</span>
          </span>
          <span className="toolbar-spacer" />
          <button className="btn btn-sm btn-ghost" onClick={() => setParams({ need: null })}>
            Show all brands
          </button>
        </div>
      )}

      {error && <div className="banner error">Couldn’t load brands: {error}</div>}
      {(!data || !team) && !error && <Loading />}
      {data && team && total === 0 && (
        <EmptyState
          title="No brands yet"
          action={
            <button className="btn btn-primary" onClick={() => setEditing('new')}>
              {Ico.plus}
              Create the first brand
            </button>
          }
        >
          Create a brand, add its brief, then assign the writers working on it.
        </EmptyState>
      )}
      {data && team && total > 0 && brands?.length === 0 && (
        <div className="empty-inline muted">
          {person ? `${person.name} has no ${filter === 'all' ? '' : STATUS[filter].label.toLowerCase() + ' '}brands${q ? ` matching “${query.trim()}”` : ''}.` : q ? `No ${filter === 'all' ? '' : STATUS[filter].label.toLowerCase() + ' '}brands match “${query.trim()}”.` : `No ${STATUS[filter]?.label.toLowerCase() || ''} brands.`}
        </div>
      )}

      {data && team && brands?.length > 0 && (
        <section className="card brands-card">
          <table className="data-table brands-table">
            <colgroup>
              <col className="c-brand" />
              <col className="c-details" />
              <col className="c-team" />
              <col className="c-act" />
            </colgroup>
            <thead>
              <tr>
                <th>Brand</th>
                <th>Brief &amp; guidelines</th>
                <th>Team</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {brands.map((b) => (
                <tr key={b.id}>
                  <td data-label="Brand">
                    <span className="row-brand">
                      <span className="brand-initial sm" aria-hidden>
                        {b.name.charAt(0).toUpperCase()}
                      </span>
                      <span className="row-brand-text">
                        <Link href={`/brands/${b.id}`} className="row-brand-name">
                          {b.name}
                        </Link>
                        <span className="muted small">
                          {b.client || 'No client'}
                          {b.status !== 'active' && (
                            <>
                              {' '}
                              · <StatusPill status={b.status} />
                            </>
                          )}
                        </span>
                      </span>
                    </span>
                  </td>
                  <td data-label="Brief & guidelines">
                    <span className={`row-brief ${b.brief ? '' : 'muted'}`}>{b.brief || 'No brief yet'}</span>
                    <GuidelineState
                      g={b.guideline}
                      onStop={() =>
                        guidelinesApi
                          .stop(b.id)
                          .then(() => (showToast(`Stopped the AI for ${b.name}`), load()))
                          .catch((e) => showToast(e.message, 'error'))
                      }
                    />
                  </td>
                  <td data-label="Team">
                    <div className="row-team">
                      <span className={`team-count ${b.members.length ? '' : 'is-zero'}`} title={`${b.members.length} assigned`}>
                        {b.members.length}
                      </span>
                      {b.members.map((m) => (
                        <span key={m.id} className={`member-chip ${personId === m.id ? 'is-focus' : ''}`} title={`${m.name}${m.designation ? ` · ${m.designation}` : ''}`}>
                          <Avatar user={m} size={22} />
                          <span className="member-chip-name">{firstName(m.name)}</span>
                          <button
                            type="button"
                            className="member-chip-x"
                            onClick={() => removeMember(b, m)}
                            disabled={removing === `${b.id}:${m.id}`}
                            aria-label={`Remove ${m.name} from ${b.name}`}
                            title={`Remove from ${b.name}`}
                          >
                            {Ico.x}
                          </button>
                        </span>
                      ))}
                      <button type="button" className="btn btn-sm btn-ghost add-member" onClick={() => setAssigning(b)}>
                        {Ico.plus}
                        {b.members.length ? 'Assign' : 'Assign people'}
                      </button>
                    </div>
                  </td>
                  <td className="cell-act">
                    <span className="row-actions">
                      <button className="icon-btn sm" onClick={() => setEditing(b)} aria-label={`Edit ${b.name}`} title="Edit">
                        {Ico.edit}
                      </button>
                      <button className="icon-btn sm danger-text" onClick={() => setDeleting(b)} aria-label={`Delete ${b.name}`} title="Delete">
                        {Ico.trash}
                      </button>
                      <Link className="icon-btn sm" href={`/brands/${b.id}`} aria-label={`Open ${b.name}`} title="Open brand">
                        {Ico.open}
                      </Link>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {editing && (
        <BrandForm
          brand={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(b, extra) => {
            const isNew = editing === 'new';
            setEditing(null);
            if (extra?.guidelineError) showToast(`Created ${b.name}, but its guidelines couldn’t be set up: ${extra.guidelineError}`, 'error', null, 9000);
            else showToast(isNew ? `Created ${b.name}` : `Saved ${b.name}`);
            if (isNew && b.status !== filter && filter !== 'all') setParams({ status: b.status });
            load();
          }}
        />
      )}
      {deleting && (
        <ConfirmDialog title={`Delete ${deleting.name}?`} confirmLabel="Delete brand" onConfirm={confirmDelete} onClose={() => setDeleting(null)} busy={busy}>
          <p>This permanently removes the brand, its brief, guidelines and assignments, and everyone’s chats about it.</p>
          <p className="muted small">To take a brand out of members’ view but keep everything, set its status to Fulfilled or Rejected instead.</p>
        </ConfirmDialog>
      )}
      {assigning?.id && (
        <AssignDialog
          title={`Assign people to ${assigning.name}`}
          sub="Only active team members are listed. Assigned members see this brand and can chat about it."
          searchPlaceholder="Search people"
          options={team.map((u) => ({
            id: u.id,
            label: u.name,
            sub: `${u.designation || u.email} · ${activeBrandCount(u)} active brand${activeBrandCount(u) === 1 ? '' : 's'}`,
            leading: <Avatar user={u} size={30} />,
            group: u.role === 'admin' ? 'Admins (see every brand anyway)' : 'Team members',
          }))}
          selected={assigning.members.map((m) => m.id)}
          onClose={() => setAssigning(null)}
          onSave={async (ids) => {
            const { brand: b } = await brandsApi.setMembers(assigning.id, ids);
            replaceBrand(b);
            refreshTeam();
            setAssigning(null);
            showToast(`Saved who’s on ${b.name}`);
          }}
        />
      )}
      {assigning?.person && (
        <AssignDialog
          title={`Brands for ${assigning.person.name}`}
          sub={assigning.person.role === 'admin' ? 'Admins see every brand anyway; assigning shows who is working on what.' : 'Members see only the Active brands they’re assigned to.'}
          searchPlaceholder="Search brands"
          emptyText="There are no brands yet."
          options={[...assigning.brands]
              .sort((a, b) => (a.status !== 'active') - (b.status !== 'active') || a.name.localeCompare(b.name))
              .map((b) => ({ id: b.id, label: b.name, sub: `${b.client || 'No client'} · ${b.members.length} assigned`, badge: b.status !== 'active' && <StatusPill status={b.status} />, group: b.status === 'active' ? 'Active' : 'Closed (not visible to members)' }))}
          selected={assigning.person.brands.map((b) => b.id)}
          onClose={() => setAssigning(null)}
          onSave={async (ids) => {
            const { user: updated } = await teamApi.setBrands(assigning.person.id, ids);
            setTeam((list) => list.map((x) => (x.id === updated.id ? updated : x)));
            setAssigning(null);
            load();
            showToast(`Saved brands for ${firstName(updated.name)}`);
          }}
        />
      )}
    </>
  );
}
