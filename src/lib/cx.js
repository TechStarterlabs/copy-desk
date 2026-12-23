/** Joins class names, skipping empty ones: cx('btn', primary && 'btn-primary', className). */
export const cx = (...names) => names.filter(Boolean).join(' ');
