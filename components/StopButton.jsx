'use client';

import { useState } from 'react';

// The one Stop button for running AI work (guidelines, audits). onStop may be async; the button waits for it.
export default function StopButton({ onStop, label = 'Stop', title = 'Stop this. Nothing else is changed.', className = '' }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={`btn btn-sm stop-btn ${className}`}
      disabled={busy}
      title={title}
      onClick={async (e) => {
        e.stopPropagation();
        setBusy(true);
        try {
          await onStop();
        } finally {
          setBusy(false);
        }
      }}
    >
      <svg viewBox="0 0 24 24" width="12" height="12" aria-hidden>
        <rect x="5" y="5" width="14" height="14" rx="3" fill="currentColor" />
      </svg>
      {busy ? 'Stopping…' : label}
    </button>
  );
}
