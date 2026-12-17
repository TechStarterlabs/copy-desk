'use client';

import { useEffect, useRef } from 'react';

// Clay modal (design system 6.12): raised surface over a blurred scrim. Esc and scrim click close it.
export default function Modal({ title, sub, onClose, children, footer, width = 560, busy = false }) {
  const ref = useRef(null);
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && !busy && onClose();
    document.addEventListener('keydown', onKey);
    const prev = document.activeElement;
    // Focus the first field (or the dialog itself) so keyboard users land inside.
    const first = ref.current?.querySelector('input:not([type=hidden]), textarea, select');
    (first || ref.current)?.focus();
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      prev?.focus?.();
    };
  }, [onClose, busy]);
  return (
    <div className="modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} ref={ref} tabIndex={-1} style={{ maxWidth: width }}>
        <div className="modal-head">
          <div>
            <h2>{title}</h2>
            {sub && <p className="muted">{sub}</p>}
          </div>
          <button className="icon-btn sm" onClick={onClose} disabled={busy} aria-label="Close">
            <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden>
              <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function ConfirmDialog({ title, children, confirmLabel = 'Delete', onConfirm, onClose, busy }) {
  return (
    <Modal
      title={title}
      onClose={onClose}
      busy={busy}
      width={460}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="btn btn-danger" onClick={onConfirm} disabled={busy}>
            {busy && <span className="spinner" />}
            {confirmLabel}
          </button>
        </>
      }
    >
      <div className="confirm-text">{children}</div>
    </Modal>
  );
}
