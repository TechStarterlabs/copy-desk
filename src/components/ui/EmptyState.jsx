import { asset } from '@/lib/base.js';

// Centred empty state (CRO Audit .empty-state) with the TSL mark on a clay tile.
export default function EmptyState({ title, children, action }) {
  return (
    <div className="empty-state">
      <span className="logo-tile empty-mark" aria-hidden>
        <img src={asset('/brand/tsl-mark.png')} alt="" />
      </span>
      <h2>{title}</h2>
      {children && <p className="muted">{children}</p>}
      {action}
    </div>
  );
}
