'use client';

import { STATUS } from '@/lib/format.js';
import { Badge } from '@/components/ui';

export function StatusPill({ status }) {
  const s = STATUS[status] || STATUS.active;
  return <Badge size="sm" className={`status-pill ${s.tone}`}>{s.label}</Badge>;
}

// Checklist progress (the checklist is hidden since audits replaced it; kept for components/checklist/Checklist.jsx).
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
