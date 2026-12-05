'use client';

import Link from 'next/link';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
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
import { netMinor, parseMinor } from '@/lib/money';
import { formatTimestamp } from '@/lib/time';
import { usePager, type Pager } from '@/lib/use-pager';
import styles from './AccountDetail.module.css';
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
        Net = credits − debits. Debit: this account is the debit side (money out). Credit: it is the
        credit side (money in).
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

/**
 * Whether a stored transfer moved this account's posted balance when it was recorded. A
 * two-phase hold (pending flag) and its void never do; a plain transfer and the post of a
 * hold do. The hold row keeps its own amount but its effect lands on the post row.
 */
export function movesPostedBalance(t: Transfer): boolean {
  return !t.flags.pending && !t.flags.voidPendingTransfer;
}

/**
 * Running posted balance (credits − debits) after each row, for rows served newest first,
 * worked back from the account's current posted balance. Rows that did not move the posted
 * balance get null. BigInt throughout; amounts are minor-unit strings.
 */
export function runningBalances(
  rows: readonly Transfer[],
  accountId: string,
  currentPosted: string,
): (string | null)[] {
  let running = parseMinor(currentPosted);
  return rows.map((t) => {
    if (!movesPostedBalance(t)) return null;
    const after = running;
    const amount = parseMinor(t.amount);
    running = directionFor(t, accountId) === 'debit' ? running + amount : running - amount;
    return after.toString();
  });
}

/**
 * Names of the given accounts, fetched once each. Unknown or failed lookups are left out so
 * the caller falls back to the short id.
 */
function useAccountNames(ids: readonly string[]): ReadonlyMap<string, string> {
  const [names, setNames] = useState<ReadonlyMap<string, string>>(() => new Map());
  const asked = useRef(new Map<string, AbortController>());
  const key = Array.from(new Set(ids)).sort().join(',');

  useEffect(() => {
    if (key === '') return;
    const ctrl = new AbortController();
    for (const id of key.split(',')) {
      const prev = asked.current.get(id);
      if (prev && !prev.signal.aborted) continue;
      asked.current.set(id, ctrl);
      api.account(id, ctrl.signal).then(
        (a) => {
          if (!ctrl.signal.aborted) setNames((m) => new Map(m).set(id, a.name));
        },
        () => {
          // No name: the short id is shown instead.
        },
      );
    }
    return () => ctrl.abort();
  }, [key]);

  return names;
}

function TransferHistory({ account }: { account: Account }) {
  const id = account.id;
  const pager = usePager<Transfer>(id, (cursor, signal) =>
    api.accountTransfers(id, { limit: PAGE_SIZE, cursor }, signal),
  );
  const names = useAccountNames(pager.items.map((t) => counterpartyOf(t, id)));
  const captionId = useId();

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
    const balances = runningBalances(
      pager.items,
      id,
      netMinor(account.creditsPosted, account.debitsPosted),
    );
    const partial = pager.hasMore;
    const balanceLabel = partial ? 'Derived balance' : 'Balance';
    body = (
      <div
        className="table-wrap"
        tabIndex={0}
        role="region"
        aria-label="Transfer history, scrollable"
      >
        <table
          className={`data ${styles.register}`}
          aria-label="Transfers table, cheque register for this account"
          aria-describedby={captionId}
        >
          <caption id={captionId}>
            Newest first. Debit = money out of this account, Credit = money in. {balanceLabel} is
            the posted balance (credits − debits) after each row, worked back from the
            account&apos;s current posted balance
            {partial ? '; older transfers are not loaded yet' : ''}. — means the row did not move
            the posted balance (a hold or a void); a hold counts on the row that posts it.
          </caption>
          <thead>
            <tr>
              <th scope="col">Date (UTC)</th>
              <th scope="col">Ref</th>
              <th scope="col">Counterparty</th>
              <th scope="col" className="num">
                Debit
              </th>
              <th scope="col">Clr</th>
              <th scope="col" className="num">
                Credit
              </th>
              <th scope="col" className="num">
                {balanceLabel}
              </th>
            </tr>
          </thead>
          <tbody>
            {pager.items.map((t, i) => {
              const out = directionFor(t, id) === 'debit';
              const other = counterpartyOf(t, id);
              const balance = balances[i] ?? null;
              const amount = <Money minor={t.amount} ledger={account.ledger} />;
              return (
                <tr key={t.id} className={balance === null ? styles.unposted : undefined}>
                  <td className={styles.date}>{formatTimestamp(t.timestamp)}</td>
                  <th scope="row" className={styles.ref} title={`${t.id} · seq ${t.seq}`}>
                    {shortId(t.id)}
                  </th>
                  <td>
                    <Link href={accountHref(other)} title={other}>
                      {names.get(other) ?? shortId(other)}
                    </Link>
                    {t.reference ? <span className={styles.memo}>{t.reference}</span> : null}
                  </td>
                  <td className={`num ${styles.debit}`}>{out ? amount : null}</td>
                  <td>
                    <StatusTag status={transferStatus(t)} />
                  </td>
                  <td className={`num ${styles.credit}`}>{out ? null : amount}</td>
                  <td className={`num ${styles.balance}`}>
                    {balance === null ? (
                      <>
                        <span aria-hidden="true">—</span>
                        <span className="visually-hidden">Not posted</span>
                      </>
                    ) : (
                      <Money minor={balance} ledger={account.ledger} />
                    )}
                  </td>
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
