import { useEffect, useState } from 'react';
import type { SaveStatus } from '../lib/saveQueue';
import { timeAgo } from '../lib/format';

export function SaveIndicator({ status, readOnly }: { status: SaveStatus; readOnly: boolean }) {
  // Re-render periodically so "Saved just now" ages naturally.
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, []);

  if (readOnly) return <span className="save-indicator muted">View only</span>;

  const { text, tone } = describe(status);
  return (
    <span
      className={`save-indicator tone-${tone}`}
      role="status"
      aria-live="polite"
      data-testid="save-status"
    >
      {text}
    </span>
  );
}

function describe(s: SaveStatus): { text: string; tone: 'muted' | 'warn' | 'error' } {
  switch (s.kind) {
    case 'saved':
      return { text: s.at ? `Saved ${timeAgo(s.at)}` : 'All changes saved', tone: 'muted' };
    case 'pending':
      return { text: 'Unsaved changes', tone: 'muted' };
    case 'saving':
      return { text: 'Saving…', tone: 'muted' };
    case 'retrying':
      return { text: `Offline, retrying (attempt ${s.attempt})…`, tone: 'warn' };
    case 'error':
      return { text: `Not saved: ${s.message}`, tone: 'error' };
    case 'conflict':
      return { text: 'Edit conflict', tone: 'error' };
  }
}
