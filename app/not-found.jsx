import Link from 'next/link';
import EmptyState from '@/components/EmptyState.jsx';

export default function NotFound() {
  return (
    <EmptyState title="This page doesn’t exist" action={<Link className="btn btn-primary" href="/brands">Go to Brands</Link>}>
      The link may be old, or the page was removed.
    </EmptyState>
  );
}
