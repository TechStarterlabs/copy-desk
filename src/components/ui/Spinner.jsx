import { cx } from '@/lib/cx.js';

/** The small spinning ring (styles.css .spinner). Decorative: say what is happening in text next to it. */
export default function Spinner({ className }) {
  return <span className={cx('spinner', className)} aria-hidden />;
}
