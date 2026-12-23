'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';

const chevron = (
  <svg className="select-chev" viewBox="0 0 24 24" width="16" height="16" aria-hidden>
    <path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const tick = (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
    <path d="M3.5 8.5l3 3 6-7" stroke="currentColor" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/**
 * Copy Desk dropdown: use this instead of the browser's <select> everywhere.
 * A pressed-in trigger (like .field) that opens a raised clay list (like the user menu).
 * Keyboard: ↑/↓ move, Enter/Space pick, Esc closes, Home/End jump, typing searches (a search box appears for long lists).
 *
 * options: [{ value, label, sub?, leading?: ReactNode, badge?: ReactNode, disabled? }]
 * searchable: force the search box on/off (default: on for more than 8 options). Search matches label and sub.
 * searchPlaceholder, noun (e.g. ['brand', 'brands']): the search box's text and a "3 of 12 brands" count under it.
 */
export default function Select({ value, onChange, options, placeholder = 'Choose…', disabled = false, ariaLabel, searchable, searchPlaceholder = 'Search', noun, className = '', id, triggerRef }) {
  const autoId = useId();
  const listId = `${id || autoId}-list`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(-1);
  const rootRef = useRef(null);
  const listRef = useRef(null);
  const btnRef = useRef(null);
  const searchRef = useRef(null);
  const typeahead = useRef({ text: '', at: 0 });

  const withSearch = searchable ?? options.length > 8;
  const q = query.trim().toLowerCase();
  const shown = useMemo(() => options.filter((o) => !q || `${o.label} ${o.sub || ''}`.toLowerCase().includes(q)), [options, q]);
  const selected = options.find((o) => String(o.value) === String(value));

  const openList = () => {
    if (disabled) return;
    setQuery('');
    setOpen(true);
  };
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) btnRef.current?.focus();
  };
  const pick = (o) => {
    if (!o || o.disabled) return;
    onChange(o.value);
    close();
  };

  // On open: highlight the selected option (or the first) and focus the search box if there is one.
  useEffect(() => {
    if (!open) return;
    const i = shown.findIndex((o) => String(o.value) === String(value));
    setActive(i >= 0 ? i : shown.findIndex((o) => !o.disabled));
    if (withSearch) searchRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(() => {
    if (open && q) setActive(shown.findIndex((o) => !o.disabled));
  }, [q, open, shown]);

  // Keep the highlighted option in view.
  useEffect(() => {
    if (open && active >= 0) listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  // Click outside closes.
  useEffect(() => {
    if (!open) return;
    const onDown = (e) => !rootRef.current?.contains(e.target) && close(false);
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const move = (dir) => {
    if (!shown.length) return;
    let i = active;
    for (let n = 0; n < shown.length; n++) {
      i = (i + dir + shown.length) % shown.length;
      if (!shown[i].disabled) return setActive(i);
    }
  };

  const onKeyDown = (e) => {
    if (disabled) return;
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault();
        openList();
      }
      return;
    }
    if (e.key === 'ArrowDown') (e.preventDefault(), move(1));
    else if (e.key === 'ArrowUp') (e.preventDefault(), move(-1));
    else if (e.key === 'Home') (e.preventDefault(), setActive(shown.findIndex((o) => !o.disabled)));
    else if (e.key === 'End') (e.preventDefault(), setActive(shown.findLastIndex((o) => !o.disabled)));
    else if (e.key === 'Enter' || (e.key === ' ' && !withSearch)) (e.preventDefault(), pick(shown[active]));
    else if (e.key === 'Escape') (e.preventDefault(), close());
    else if (e.key === 'Tab') close(false);
    else if (!withSearch && e.key.length === 1 && !e.metaKey && !e.ctrlKey) {
      // Type-ahead without a search box: jump to the first option starting with what was typed.
      const t = typeahead.current;
      t.text = Date.now() - t.at > 700 ? e.key.toLowerCase() : t.text + e.key.toLowerCase();
      t.at = Date.now();
      const i = shown.findIndex((o) => !o.disabled && o.label.toLowerCase().startsWith(t.text));
      if (i >= 0) setActive(i);
    }
  };

  return (
    <div className={`select ${open ? 'is-open' : ''} ${disabled ? 'is-disabled' : ''} ${className}`} ref={rootRef} onKeyDown={onKeyDown}>
      <button
        type="button"
        id={id}
        ref={(el) => {
          btnRef.current = el;
          if (triggerRef) triggerRef.current = el;
        }}
        className="field select-trigger"
        onClick={() => (open ? close() : openList())}
        disabled={disabled}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={ariaLabel}
        aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
      >
        {selected?.leading}
        <span className={`select-value ${selected ? '' : 'is-placeholder'}`}>
          {selected ? selected.label : placeholder}
          {selected?.sub && <span className="select-sub"> · {selected.sub}</span>}
        </span>
        {selected?.badge}
        {chevron}
      </button>
      {open && (
        <div className="select-pop">
          {withSearch && (
            <label className="search select-search">
              <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden>
                <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="2" />
                <path d="m16 16 4 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
              <input ref={searchRef} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={searchPlaceholder} aria-label={searchPlaceholder} aria-controls={listId} autoComplete="off" spellCheck={false} />
            </label>
          )}
          {withSearch && noun && (
            <div className="select-count" aria-live="polite">
              {q ? `${shown.length} of ${options.length} ${options.length === 1 ? noun[0] : noun[1]}` : `${options.length} ${options.length === 1 ? noun[0] : noun[1]}`}
            </div>
          )}
          <ul className="select-list" role="listbox" id={listId} ref={listRef} aria-label={ariaLabel}>
            {shown.length === 0 && <li className="select-empty">{q ? `Nothing matches “${query.trim()}”.` : 'Nothing to choose from.'}</li>}
            {shown.map((o, i) => {
              const isSel = String(o.value) === String(value);
              return (
                <li
                  key={o.value}
                  id={`${listId}-${i}`}
                  data-index={i}
                  role="option"
                  aria-selected={isSel}
                  aria-disabled={o.disabled || undefined}
                  className={`select-option ${i === active ? 'is-active' : ''} ${isSel ? 'is-selected' : ''} ${o.disabled ? 'is-disabled' : ''}`}
                  onMouseEnter={() => !o.disabled && setActive(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(o)}
                >
                  {o.leading}
                  <span className="select-option-text">
                    <span className="select-option-label">{o.label}</span>
                    {o.sub && <span className="select-option-sub">{o.sub}</span>}
                  </span>
                  {o.badge}
                  <span className="select-tick">{isSel && tick}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
