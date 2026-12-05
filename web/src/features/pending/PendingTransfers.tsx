'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Loading } from '@/components/Loading';
import { Money } from '@/components/Money';
import { Pane } from '@/components/Pane';
import { ProblemText } from '@/components/ProblemText';
import { StatusTag, type Status } from '@/components/StatusTag';
import { api } from '@/lib/api/client';
import type { Transfer, Written } from '@/lib/api/models';
import { shortId } from '@/lib/ids';
import { useNotices } from '@/lib/notices';
import { useReceipt } from '@/lib/receipt';
import { formatRemaining, formatTimestamp } from '@/lib/time';
import { usePager } from '@/lib/use-pager';
import { ResolveDialog } from './ResolveDialog';
import type { PendingAction } from './resolution';

export const PAGE_SIZE = 50;
/** Under this many ms left, the countdown is flagged as running out. */
export const SOON_MS = 60_000;

const EXPIRED: Status = { tone: 'muted', glyph: '○', word: 'Expired' };

interface Active {
  action: PendingAction;
  transfer: Transfer;
}

/** Two-phase holds waiting to be posted or voided, with a live expiry countdown. */
export function PendingTransfers() {
  const notices = useNotices();
  const receipt = useReceipt();
  const pager = usePager('pending', (cursor, signal) =>
    api.transfers({ pendingStatus: 'PENDING', limit: PAGE_SIZE, cursor }, signal),
  );
  const [now, setNow] = useState(() => Date.now());
  const [active, setActive] = useState<Active | null>(null);
  const [ids, setIds] = useState<Record<string, string>>({});
  const tableRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const rememberId = useCallback(
    (key: string, id: string) => setIds((all) => (all[key] === id ? all : { ...all, [key]: id })),
    [],
  );

  const close = useCallback(() => setActive(null), []);

  const resolved = (a: Active, { value, replay }: Written<Transfer>, key: string) => {
    setIds((all) => {
      const next = { ...all };
      delete next[key];
      return next;
    });
    pager.remove((t) => t.id === a.transfer.id);
    setActive(null);
    const verb = a.action === 'post' ? 'posted' : 'voided';
    const name = `Transfer ${shortId(a.transfer.id)}`;
    notices.success(
      replay ? `${name} was already ${verb}.` : `${name} ${verb}.`,
      replay ? 'exists' : 'created',
    );
    if (a.action === 'post') receipt.print(value);
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Pending transfers</h1>
          <p>Holds waiting to be posted or voided.</p>
        </div>
        <Link className="key" href="/transfers/new">
          New transfer
        </Link>
      </div>

      <Pane
        title="Pending blotter"
        bodyless
        actions={
          <button
            type="button"
            className="key key--small"
            aria-label="Refresh pending transfers"
            onClick={pager.refresh}
          >
            Refresh
          </button>
        }
      >
        <div className="pane__body">
          <p className="muted" style={{ margin: 0 }}>
            POST moves the hold into the balances (all of it, or a smaller part; the rest is
            released). VOID releases the hold. Each action is sent as a new transfer with its own
            id.
          </p>
        </div>
        {pager.status === 'loading' ? (
          <Loading what="pending transfers" />
        ) : pager.status === 'error' ? (
          <div className="pane__body stack">
            <p className="state state--error" style={{ padding: 0 }}>
              Pending transfers could not be loaded.
            </p>
            {pager.error ? <ProblemText problem={pager.error} retry={pager.refresh} /> : null}
          </div>
        ) : pager.isEmpty ? (
          <p className="state">Nothing is pending. Create a two-phase transfer to see it here.</p>
        ) : (
          <>
            <div
              ref={tableRef}
              className="table-wrap"
              tabIndex={0}
              role="region"
              aria-label="Pending transfers table, scrollable"
            >
              <table className="data">
                <caption className="visually-hidden">Pending transfers, newest first</caption>
                <thead>
                  <tr>
                    <th scope="col">Id</th>
                    <th scope="col">Debit → credit</th>
                    <th scope="col" className="num">
                      Amount
                    </th>
                    <th scope="col">Reserved at</th>
                    <th scope="col">Exp in</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pager.items.map((t) => (
                    <PendingRow
                      key={t.id}
                      transfer={t}
                      now={now}
                      onAction={(action) => setActive({ action, transfer: t })}
                    />
                  ))}
                </tbody>
              </table>
            </div>
            {pager.hasMore || (pager.error && pager.status === 'loaded') ? (
              <div className="pane__foot">
                {pager.hasMore ? (
                  <button
                    type="button"
                    className="key"
                    onClick={pager.loadMore}
                    disabled={pager.loadingMore}
                    aria-busy={pager.loadingMore || undefined}
                  >
                    {pager.loadingMore ? 'Loading…' : 'Load more'}
                  </button>
                ) : null}
                {pager.error ? <ProblemText problem={pager.error} /> : null}
              </div>
            ) : null}
          </>
        )}
      </Pane>

      {active ? (
        <ResolveDialog
          action={active.action}
          transfer={active.transfer}
          ids={ids}
          rememberId={rememberId}
          onResolved={(result, key) => resolved(active, result, key)}
          onStale={pager.refresh}
          onClose={close}
          fallbackFocus={tableRef}
        />
      ) : null}
    </>
  );
}

function PendingRow({
  transfer: t,
  now,
  onAction,
}: {
  transfer: Transfer;
  now: number;
  onAction: (action: PendingAction) => void;
}) {
  const remaining = t.expiresAt === null ? null : Date.parse(t.expiresAt) - now;
  const expired = remaining !== null && remaining <= 0;
  const short = shortId(t.id);
  return (
    <tr data-id={t.id}>
      <th scope="row">
        <code title={t.id}>{short}</code>
        {t.reference ? (
          <>
            <br />
            <span className="muted">{t.reference}</span>
          </>
        ) : null}
      </th>
      <td>
        <Link href={`/accounts/${t.debitAccountId}`} title={t.debitAccountId}>
          {shortId(t.debitAccountId)}
        </Link>
        <span aria-hidden="true"> → </span>
        <span className="visually-hidden"> to </span>
        <Link href={`/accounts/${t.creditAccountId}`} title={t.creditAccountId}>
          {shortId(t.creditAccountId)}
        </Link>
      </td>
      <td className="num">
        <Money minor={t.amount} ledger={t.ledger} />
      </td>
      <td>
        <time dateTime={t.timestamp}>{formatTimestamp(t.timestamp)}</time>
      </td>
      <td className="num">
        {remaining === null ? (
          <span className="muted">No expiry</span>
        ) : expired ? (
          <>
            <StatusTag status={EXPIRED} />
            <br />
            <span className="muted">Awaiting release</span>
          </>
        ) : (
          <span
            className="countdown"
            data-soon={remaining < SOON_MS ? 'true' : undefined}
            title={t.expiresAt ? formatTimestamp(t.expiresAt) : undefined}
          >
            {remaining < SOON_MS ? <span aria-hidden="true">◆ </span> : null}
            {formatRemaining(remaining)}
          </span>
        )}
      </td>
      <td>
        <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
          <button
            type="button"
            className="key key--small key--go"
            disabled={expired}
            aria-label={`Post transfer ${short}`}
            onClick={() => onAction('post')}
          >
            Post
          </button>
          <button
            type="button"
            className="key key--small key--stop"
            disabled={expired}
            aria-label={`Void transfer ${short}`}
            onClick={() => onAction('void')}
          >
            Void
          </button>
        </div>
      </td>
    </tr>
  );
}
