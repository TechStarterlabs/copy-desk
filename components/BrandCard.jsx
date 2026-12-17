'use client';

import { STATUS } from '@/lib/format.js';

export function StatusPill({ status }) {
  const s = STATUS[status] || STATUS.active;
  return <span className={`pill pill-sm status-pill ${s.tone}`}>{s.label}</span>;
}

// Checklist progress (the checklist is hidden since audits replaced it; kept for components/Checklist.jsx).
export function ChecklistProgress({ done, total, label = true }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <span className="check-progress" title={`${done} of ${total} checklist items done`}>
      <span className="bar thin" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label="Checklist progress">
        <span style={{ width: `${pct}%` }} className={done === total && total ? 'is-complete' : ''} />
      </span>
      {label && (
        <span className="check-progress-text">
          {done}/{total}
        </span>
      )}
    </span>
  );
}
