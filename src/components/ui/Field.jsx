import { cx } from '@/lib/cx.js';

/**
 * One form row: label, the control, an optional hint and an optional error (copy-desk.css .form-row).
 * Renders a <label> so clicking the label focuses the control. For a group of buttons (no single control to focus),
 * pass as="div" and labelId, and point the group's aria-labelledby at labelId.
 */
export default function Field({ label, hint, error, as: Tag = 'label', labelId, className, children }) {
  return (
    <Tag className={cx('form-row', className)}>
      {label && (
        <span className="field-label" id={labelId}>
          {label}
        </span>
      )}
      {children}
      {hint && <span className="field-hint">{hint}</span>}
      {error && <p className="field-error">{error}</p>}
    </Tag>
  );
}

/** A text input in the clay style. `invalid` outlines it in red (pair it with a Field error). */
export function TextInput({ invalid = false, className, ...props }) {
  return <input className={cx('field', invalid && 'has-error', className)} {...props} />;
}

/** A multi-line text box in the clay style. */
export function TextArea({ invalid = false, className, ...props }) {
  return <textarea className={cx('field', 'textarea', invalid && 'has-error', className)} {...props} />;
}

/** Small "optional" (or any) note shown after a field label. */
export const LabelNote = ({ children }) => <span className="muted small">{children}</span>;
