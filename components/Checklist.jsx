'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { checklistApi } from '@/lib/api.js';
import { fullDate, when } from '@/lib/format.js';
import Avatar from './Avatar.jsx';
import { ChecklistProgress } from './BrandCard.jsx';
import { ConfirmDialog } from './Modal.jsx';
import { useUser } from './Root.jsx';
import { useToast } from './Toast.jsx';

const tick = (
  <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden>
    <path d="M3.5 8.5l3 3 6-7" stroke="currentColor" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const trash = (
  <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden>
    <path d="M5 7h14M10 7V5h4v2m-7 0 .8 12h8.4L17 7" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const firstName = (p) => (p?.name || p?.email || 'Someone').split(' ')[0];

// The brand checklist: predefined + custom items, each showing who ticked it and when. Ticking is optimistic and
// rolls back if the server refuses. The list reloads when the tab regains focus, to pick up other people's ticks.
export default function Checklist({ brandId, onProgress }) {
  const me = useUser();
  const showToast = useToast();
  const [list, setList] = useState(null);
  const [error, setError] = useState(null);
  const [pending, setPending] = useState(() => new Set());
  const [label, setLabel] = useState('');
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef(null);

  const apply = useCallback(
    (c) => {
      setList(c);
      onProgress?.({ done: c.done, total: c.total });
    },
    [onProgress],
  );

  const load = useCallback(async () => {
    try {
      apply((await checklistApi.get(brandId)).checklist);
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  }, [brandId, apply]);

  useEffect(() => {
    load();
    const onFocus = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', onFocus);
    return () => document.removeEventListener('visibilitychange', onFocus);
  }, [load]);

  const toggle = async (item) => {
    if (pending.has(item.key)) return;
    const done = !item.done;
    const before = list;
    const optimistic = {
      ...list,
      items: list.items.map((i) => (i.key === item.key ? { ...i, done: done ? { at: new Date().toISOString(), by: { id: me.id, name: me.name, email: me.email, avatarUrl: me.avatarUrl } } : null } : i)),
      done: list.done + (done ? 1 : -1),
    };
    apply(optimistic);
    setPending((p) => new Set(p).add(item.key));
    try {
      apply((await checklistApi.setDone(brandId, item.key, done)).checklist);
    } catch (e) {
      apply(before);
      showToast(e.message, 'error');
      if (e.status === 404) load();
    } finally {
      setPending((p) => {
        const n = new Set(p);
        n.delete(item.key);
        return n;
      });
    }
  };

  const add = async (e) => {
    e.preventDefault();
    const v = label.trim();
    if (!v) return setAddError('Give the item a name.');
    setAdding(true);
    setAddError(null);
    try {
      apply((await checklistApi.add(brandId, v)).checklist);
      setLabel('');
      inputRef.current?.focus();
    } catch (err) {
      setAddError(err.message);
    } finally {
      setAdding(false);
    }
  };

  const confirmRemove = async () => {
    setBusy(true);
    try {
      apply((await checklistApi.remove(brandId, removing.key)).checklist);
      showToast(`Removed “${removing.label}”`);
      setRemoving(null);
    } catch (e) {
      showToast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card checklist-card">
      <div className="card-title-row">
        <h2 className="card-title">Checklist</h2>
        {list && (
          <span className="checklist-summary">
            <span className="muted small">
              {list.done} of {list.total} done
            </span>
            <ChecklistProgress done={list.done} total={list.total} label={false} />
          </span>
        )}
      </div>
      {error && !list && <div className="banner error">Couldn’t load the checklist: {error}</div>}
      {!list && !error && <p className="muted">Loading the checklist…</p>}
      {list && (
        <ul className="check-list">
          {list.items.map((item) => (
            <li key={item.key} className={`check-row ${item.done ? 'is-done' : ''}`}>
              <label className="check-main">
                <span className="checkbox">
                  <input type="checkbox" checked={!!item.done} onChange={() => toggle(item)} disabled={pending.has(item.key)} />
                  <span className="box" aria-hidden>
                    {tick}
                  </span>
                </span>
                <span className="check-label">{item.label}</span>
                {item.custom && <span className="pill pill-sm tone-slate check-tag" title={item.addedBy ? `Added by ${item.addedBy.name} · ${fullDate(item.addedAt)}` : 'Custom item'}>Custom</span>}
              </label>
              <span className="check-meta">
                {item.done ? (
                  <span className="check-who" title={`Ticked by ${item.done.by?.name || 'a removed user'} · ${fullDate(item.done.at)}`}>
                    {item.done.by && <Avatar user={item.done.by} size={24} />}
                    <span>
                      <span className="check-who-name">{item.done.by?.id === me.id ? 'You' : firstName(item.done.by)}</span>
                      <span className="muted"> · {when(item.done.at)}</span>
                    </span>
                  </span>
                ) : (
                  <span className="muted small check-not-done">Not done</span>
                )}
                {item.canDelete && (
                  <button className="icon-btn sm check-remove" onClick={() => setRemoving(item)} aria-label={`Remove ${item.label}`} title="Remove this custom item">
                    {trash}
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {list && (
        <form className="check-add" onSubmit={add} noValidate>
          <input
            ref={inputRef}
            className={`field ${addError ? 'has-error' : ''}`}
            value={label}
            onChange={(e) => {
              setLabel(e.target.value);
              setAddError(null);
            }}
            maxLength={120}
            placeholder="Add a custom item for this brand"
            aria-label="New checklist item"
          />
          <button className="btn" type="submit" disabled={adding || !label.trim()}>
            {adding && <span className="spinner" />}
            Add item
          </button>
          {addError && <p className="field-error check-add-error">{addError}</p>}
        </form>
      )}
      {removing && (
        <ConfirmDialog title={`Remove “${removing.label}”?`} confirmLabel="Remove item" onConfirm={confirmRemove} onClose={() => setRemoving(null)} busy={busy}>
          <p>This removes the custom item{removing.done ? ' and its tick' : ''} from this brand’s checklist for everyone.</p>
        </ConfirmDialog>
      )}
    </section>
  );
}
