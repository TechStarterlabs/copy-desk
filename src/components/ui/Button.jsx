import { cx } from '@/lib/cx.js';
import Spinner from './Spinner.jsx';

const VARIANTS = { default: null, primary: 'btn-primary', ghost: 'btn-ghost', danger: 'btn-danger' };
const SIZES = { md: null, sm: 'btn-sm', lg: 'btn-lg' };

/** The button classes, for a link that should look like a button: <Link className={buttonClass({ variant: 'primary' })}>. */
export const buttonClass = ({ variant = 'default', size = 'md', className } = {}) => cx('btn', VARIANTS[variant], SIZES[size], className);

/**
 * The clay button (styles.css .btn).
 *   variant  'default' | 'primary' | 'ghost' | 'danger'
 *   size     'md' | 'sm' | 'lg'
 *   loading  shows a spinner before the label (and nothing else changes: disable it yourself if needed)
 * Every other prop goes to the <button>. Like a plain <button>, it submits a surrounding form unless type="button".
 */
export default function Button({ variant = 'default', size = 'md', loading = false, className, children, ...props }) {
  return (
    <button className={buttonClass({ variant, size, className })} {...props}>
      {loading && <Spinner />}
      {children}
    </button>
  );
}

/** The icon-button classes, for a link that should look like one. */
export const iconButtonClass = ({ size = 'md', className } = {}) => cx('icon-btn', size === 'sm' && 'sm', className);

/** A square icon-only button (styles.css .icon-btn). Give it an aria-label. */
export function IconButton({ size = 'md', className, children, ...props }) {
  return (
    <button className={iconButtonClass({ size, className })} {...props}>
      {children}
    </button>
  );
}
