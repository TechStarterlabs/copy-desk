import { asset } from '@/lib/base.js';

// Loading state with the animated TSL logo (same as the CRO Audit tool).
export default function Loading({ label }) {
  return (
    <div className="loading" role="status" aria-live="polite">
      <div className="logo-tile" style={{ borderRadius: 40 }}>
        <img src={asset('/brand/tsl-logo-anim.gif')} alt="The Starter Labs" />
      </div>
      {label && <span>{label}</span>}
    </div>
  );
}
