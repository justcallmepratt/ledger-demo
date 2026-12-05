'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Loading } from '@/components/Loading';
import { Money } from '@/components/Money';
import { Pane } from '@/components/Pane';
import { ProblemText } from '@/components/ProblemText';
import { StatusTag, transferStatus } from '@/components/StatusTag';
import { api } from '@/lib/api/client';
import type { Account, BalanceSnapshot, Transfer } from '@/lib/api/models';
import { ApiProblem } from '@/lib/api/problem';
import { useLedgers } from '@/lib/ledgers';
import { shortId } from '@/lib/ids';
import { netMinor } from '@/lib/money';
import { formatTimestamp } from '@/lib/time';
import { usePager, type Pager } from '@/lib/use-pager';
import { FlagCodes } from './FlagCodes';

export const PAGE_SIZE = 25;

export type Direction = 'debit' | 'credit';

/** Direction of a transfer relative to `accountId`: it is the debit side or the credit side. */
export function directionFor(transfer: Transfer, accountId: string): Direction {
  return transfer.debitAccountId === accountId ? 'debit' : 'credit';
}

/** The other account of a transfer, seen from `accountId`. */
export function counterpartyOf(transfer: Transfer, accountId: string): string {
  return directionFor(transfer, accountId) === 'debit'
    ? transfer.creditAccountId
    : transfer.debitAccountId;
}

const accountHref = (id: string) => `/accounts/${encodeURIComponent(id)}`;

interface AccountLoad {
  key: string;
  account: Account | null;
  problem: ApiProblem | null;
}

export function AccountDetail({ id }: { id: string }) {
  const [attempt, setAttempt] = useState(0);
  const [load, setLoad] = useState<AccountLoad | null>(null);
  const key = `${id}#${attempt}`;

  useEffect(() => {
    const ctrl = new AbortController();
    api.account(id, ctrl.signal).then(
      (account) => {
        if (!ctrl.signal.aborted) setLoad({ key, account, problem: null });
      },
      (e: unknown) => {
        if (!ctrl.signal.aborted) setLoad({ key, account: null, problem: ApiProblem.from(e) });
      },
    );
    return () => ctrl.abort();
  }, [id, key]);

  const current = load !== null && load.key === key ? load : null;
  const account = current?.account ?? null;
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{account?.name ?? 'Account'}</h1>
          <p>
            ACCOUNT <span className="num">{id}</span>
          </p>
        </div>
        <div className="form-actions" style={{ marginTop: 0 }}>
          <Link className="key key--small" href="/">
            ◂ ACCOUNTS
          </Link>
          <Link className="key key--small key--go" href="/transfers/new">
            NEW TRANSFER ▸
          </Link>
        </div>
      </div>

      {current === null ? (
        <Loading what="account" />
      ) : current.problem ? (
        <div className="state state--error">
          <p>This account could not be loaded.</p>
          <ProblemText
            problem={current.problem}
            retry={current.problem.retryable ? retry : undefined}
          />
          <p>
            <Link href="/">◂ Back to the dashboard</Link>
          </p>
        </div>
      ) : account ? (
        <div className="stack">
          <AccountPane account={account} />
          <TransferHistory key={`t:${key}`} account={account} />
          {account.flags.history ? <BalanceHistory key={`b:${key}`} account={account} /> : null}
        </div>
      ) : null}
    </>
  );
}

function AccountPane({ account: a }: { account: Account }) {
  const { get } = useLedgers();
  const currency = get(a.ledger)?.currency;
  return (
    <Pane title="ACCOUNT">
      <dl className="kv">
        <dt>Name</dt>
        <dd>{a.name}</dd>
        <dt>Id</dt>
        <dd className="num" style={{ textAlign: 'left' }}>
          {a.id}
        </dd>
        <dt>Ledger</dt>
        <dd>
          {a.ledger}
          {currency ? ` · ${currency}` : null}
        </dd>
        <dt>Code</dt>
        <dd>{a.code}</dd>
        <dt>Flags</dt>
        <dd>
          <FlagCodes flags={a.flags} />
        </dd>
        <dt>Created</dt>
        <dd>{formatTimestamp(a.createdAt)}</dd>
        <dt>Debits posted</dt>
        <dd>
          <Money minor={a.debitsPosted} ledger={a.ledger} />
        </dd>
        <dt>Debits pending</dt>
        <dd>
          <Money minor={a.debitsPending} ledger={a.ledger} />
        </dd>
        <dt>Credits posted</dt>
        <dd>
          <Money minor={a.creditsPosted} ledger={a.ledger} />
        </dd>
        <dt>Credits pending</dt>
        <dd>
          <Money minor={a.creditsPending} ledger={a.ledger} />
        </dd>
        <dt>Net (posted)</dt>
        <dd>
          <Money minor={netMinor(a.creditsPosted, a.debitsPosted)} ledger={a.ledger} />
        </dd>
        <dt>Net (pending)</dt>
        <dd>
          <Money minor={netMinor(a.creditsPending, a.debitsPending)} ledger={a.ledger} />
        </dd>
      </dl>
      <p className="muted">
        Net = credits − debits. DR: this account is the debit side (money out). CR: it is the credit
        side (money in).
      </p>
    </Pane>
  );
}

/** The "MORE ▸" key and any load-more failure, for a pane footer. */
function MoreKey<T>({ pager, what }: { pager: Pager<T>; what: string }) {
  if (pager.status !== 'loaded' || (!pager.hasMore && !pager.error)) return null;
  return (
    <>
      {pager.error ? <ProblemText problem={pager.error} /> : null}
      {pager.hasMore ? (
        <button
          type="button"
          className="key key--small"
          onClick={pager.loadMore}
          disabled={pager.loadingMore}
          aria-busy={pager.loadingMore}
          aria-label={pager.loadingMore ? `Loading more ${what}` : `More ${what}`}
        >
          {pager.loadingMore ? 'LOADING…' : 'MORE ▸'}
        </button>
      ) : null}
    </>
  );
}

function TransferHistory({ account }: { account: Account }) {
  const id = account.id;
  const pager = usePager<Transfer>(id, (cursor, signal) =>
    api.accountTransfers(id, { limit: PAGE_SIZE, cursor }, signal),
  );

  let body: React.ReactNode;
  if (pager.status === 'loading') {
    body = <Loading what="transfers" />;
  } else if (pager.status === 'error') {
    body = (
      <div className="state state--error">
        <p>Transfers could not be loaded.</p>
        {pager.error ? <ProblemText problem={pager.error} retry={pager.refresh} /> : null}
      </div>
    );
  } else if (pager.isEmpty) {
    body = <p className="state">No transfers touch this account yet.</p>;
  } else {
    body = (
      <div
        className="table-wrap"
        tabIndex={0}
        role="region"
        aria-label="Transfer history, scrollable"
      >
        <table className="data">
          <caption>
            Newest first. Direction is relative to this account: DR = debit (money out), CR = credit
            (money in).
          </caption>
          <thead>
            <tr>
              <th scope="col" className="num">
                Seq
              </th>
              <th scope="col">Time (UTC)</th>
              <th scope="col">Dir</th>
              <th scope="col">Counterparty</th>
              <th scope="col" className="num">
                Amount
              </th>
              <th scope="col">Status</th>
              <th scope="col">Reference</th>
            </tr>
          </thead>
          <tbody>
            {pager.items.map((t) => {
              const out = directionFor(t, id) === 'debit';
              const other = counterpartyOf(t, id);
              return (
                <tr key={t.id}>
                  <th scope="row" className="num">
                    {t.seq}
                  </th>
                  <td>{formatTimestamp(t.timestamp)}</td>
                  <td>
                    <span aria-hidden="true">{out ? 'DR' : 'CR'}</span>
                    <span className="visually-hidden">{out ? 'Debit (out)' : 'Credit (in)'}</span>
                  </td>
                  <td>
                    <Link href={accountHref(other)} title={other}>
                      {shortId(other)}
                    </Link>
                  </td>
                  <td className="num">
                    <span className="visually-hidden">{out ? 'minus ' : 'plus '}</span>
                    <span aria-hidden="true">{out ? '−' : '+'}</span>
                    <Money minor={t.amount} ledger={t.ledger} />
                  </td>
                  <td>
                    <StatusTag status={transferStatus(t)} />
                  </td>
                  <td>{t.reference ?? <span className="muted">—</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  const footer = <MoreKey pager={pager} what="transfers" />;
  return (
    <Pane
      title="TRANSFER HISTORY"
      bodyless={pager.status === 'loaded' && !pager.isEmpty}
      footer={pager.status === 'loaded' && (pager.hasMore || pager.error) ? footer : undefined}
    >
      {body}
    </Pane>
  );
}

function BalanceHistory({ account }: { account: Account }) {
  const id = account.id;
  const pager = usePager<BalanceSnapshot>(id, (cursor, signal) =>
    api.accountBalances(id, { limit: PAGE_SIZE, cursor }, signal),
  );

  let body: React.ReactNode;
  if (pager.status === 'loading') {
    body = <Loading what="balance history" />;
  } else if (pager.status === 'error') {
    // Only accounts with the history flag are asked; a 422 means the flag and the server
    // disagree, which a retry will not fix.
    const notEnabled = pager.error?.code === 'history_not_enabled';
    body = (
      <div className="state state--error">
        <p>Balance history could not be loaded.</p>
        {pager.error ? (
          <ProblemText problem={pager.error} retry={notEnabled ? undefined : pager.refresh} />
        ) : null}
      </div>
    );
  } else if (pager.isEmpty) {
    body = <p className="state">No balance snapshots yet.</p>;
  } else {
    body = (
      <div
        className="table-wrap"
        tabIndex={0}
        role="region"
        aria-label="Balance history, scrollable"
      >
        <table className="data">
          <caption>Balance after each transfer, newest first.</caption>
          <thead>
            <tr>
              <th scope="col" className="num">
                Seq
              </th>
              <th scope="col">Time (UTC)</th>
              <th scope="col" className="num">
                Debits posted
              </th>
              <th scope="col" className="num">
                Debits pending
              </th>
              <th scope="col" className="num">
                Credits posted
              </th>
              <th scope="col" className="num">
                Credits pending
              </th>
              <th scope="col" className="num">
                Net (posted)
              </th>
            </tr>
          </thead>
          <tbody>
            {pager.items.map((s) => (
              <tr key={`${s.transferId}#${s.seq}`}>
                <th scope="row" className="num">
                  {s.seq}
                </th>
                <td>{formatTimestamp(s.timestamp)}</td>
                <td className="num">
                  <Money minor={s.debitsPosted} ledger={account.ledger} />
                </td>
                <td className="num">
                  <Money minor={s.debitsPending} ledger={account.ledger} />
                </td>
                <td className="num">
                  <Money minor={s.creditsPosted} ledger={account.ledger} />
                </td>
                <td className="num">
                  <Money minor={s.creditsPending} ledger={account.ledger} />
                </td>
                <td className="num">
                  <Money
                    minor={netMinor(s.creditsPosted, s.debitsPosted)}
                    ledger={account.ledger}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <Pane
      title="BALANCE HISTORY"
      bodyless={pager.status === 'loaded' && !pager.isEmpty}
      footer={
        pager.status === 'loaded' && (pager.hasMore || pager.error) ? (
          <MoreKey pager={pager} what="balance history" />
        ) : undefined
      }
    >
      {body}
    </Pane>
  );
}
