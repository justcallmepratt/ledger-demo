'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Pane } from '@/components/Pane';
import { api } from '@/lib/api/client';
import type { Account } from '@/lib/api/models';
import { useFeed } from '@/lib/feed';
import { useRecon } from '@/lib/recon';
import { formatTimestamp } from '@/lib/time';
import { usePager } from '@/lib/use-pager';
import { AccountsPane } from './AccountsPane';
import { NewAccountDialog } from './NewAccountDialog';
import { ReconPane } from './ReconPane';

export const ACCOUNTS_PAGE_SIZE = 50;
export const LATEST_SIZE = 6;

/** Route `/`: reconciliation, the latest activity, and the accounts grid. */
export function Dashboard() {
  const [dialogOpen, setDialogOpen] = useState(false);
  const { check } = useRecon();
  const accounts = usePager<Account>('accounts', (cursor, signal) =>
    api.accounts({ limit: ACCOUNTS_PAGE_SIZE, cursor }, signal),
  );

  const onCreated = (a: Account) => {
    setDialogOpen(false);
    // A replay returns the stored account: move it to the top rather than listing it twice.
    accounts.remove((x) => x.id === a.id);
    accounts.prepend(a);
    check();
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Dashboard</h1>
          <p>Double-entry ledger. Exact integer money.</p>
        </div>
        <div className="form-actions" style={{ marginTop: 0 }}>
          <Link className="key" href="/transfers/new">
            New transfer
          </Link>
          <button type="button" className="key" onClick={() => setDialogOpen(true)}>
            New account
          </button>
        </div>
      </div>

      <div className="stack">
        <div className="grid grid--wide">
          <ReconPane />
          <LatestPane />
        </div>
        <AccountsPane accounts={accounts} />
      </div>

      {dialogOpen ? (
        <NewAccountDialog onClose={() => setDialogOpen(false)} onCreated={onCreated} />
      ) : null}
    </>
  );
}

const FEED_LABEL = {
  connecting: 'Connecting…',
  live: '● Live',
  reconnecting: '✕ Reconnecting…',
  closed: '✕ Disconnected',
} as const;

/** The newest few events from the shared live feed, as a list (the tape up top is decorative). */
function LatestPane() {
  const { items, status, loaded } = useFeed();
  const latest = items.slice(0, LATEST_SIZE);
  return (
    <Pane
      title="Latest"
      actions={
        <Link className="key key--small" href="/activity">
          Full feed
        </Link>
      }
    >
      <p className="muted" role="status" style={{ marginTop: 0 }}>
        Feed: {FEED_LABEL[status]}
      </p>
      <ul
        aria-live="polite"
        aria-relevant="additions"
        aria-label="Latest activity"
        style={{ listStyle: 'none', margin: 0, padding: 0 }}
      >
        {latest.map((i) => (
          <li key={i.eventId} style={{ marginBottom: '0.5rem' }}>
            <span className="muted">
              <time dateTime={i.occurredAt}>{formatTimestamp(i.occurredAt)}</time>
            </span>
            <br />
            {i.summary}
          </li>
        ))}
      </ul>
      {loaded && latest.length === 0 ? (
        <p className="state">No activity yet. Make a transfer and it appears here.</p>
      ) : null}
    </Pane>
  );
}
