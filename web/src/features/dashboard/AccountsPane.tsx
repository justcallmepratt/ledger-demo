'use client';

import Link from 'next/link';
import { Loading } from '@/components/Loading';
import { Money } from '@/components/Money';
import { Pane } from '@/components/Pane';
import { ProblemText } from '@/components/ProblemText';
import type { Account } from '@/lib/api/models';
import { netMinor } from '@/lib/money';
import type { Pager } from '@/lib/use-pager';
import { FlagCodes, FlagLegend } from './FlagCodes';

/** The accounts grid: one row per account, the four counters, net and flags, keyset paged. */
export function AccountsPane({ accounts }: { accounts: Pager<Account> }) {
  return (
    <Pane
      title="Accounts"
      actions={
        <button type="button" className="key key--small" onClick={accounts.refresh}>
          Refresh<span className="visually-hidden"> accounts</span>
        </button>
      }
      footer={accounts.status === 'loaded' && !accounts.isEmpty ? <FlagLegend /> : undefined}
    >
      <div className="stack">
        <p className="muted" style={{ margin: 0 }}>
          Net = credits posted − debits posted. A transfer raises the debit account&apos;s debits
          and the credit account&apos;s credits, so an account that has mostly received money has a
          positive net. Pending amounts are holds from two-phase transfers; they are not part of net
          until posted.
        </p>
        <Body accounts={accounts} />
      </div>
    </Pane>
  );
}

function Body({ accounts }: { accounts: Pager<Account> }) {
  if (accounts.status === 'loading') return <Loading what="accounts" />;
  if (accounts.status === 'error') {
    return (
      <div className="state state--error">
        <p style={{ margin: 0 }}>Accounts could not be loaded.</p>
        {accounts.error ? <ProblemText problem={accounts.error} retry={accounts.refresh} /> : null}
      </div>
    );
  }
  if (accounts.isEmpty) {
    return <p className="state">No accounts yet. Create the first one with New account.</p>;
  }
  return (
    <>
      <div className="table-wrap" tabIndex={0} role="region" aria-label="Accounts, scrollable">
        <table className="data" data-perf="accounts">
          <caption>Accounts. Amounts in each account&apos;s own currency.</caption>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col" className="num">
                Ledger
              </th>
              <th scope="col" className="num">
                Code
              </th>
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
              <th scope="col">Flags</th>
            </tr>
          </thead>
          <tbody>
            {accounts.items.map((a) => (
              <Row key={a.id} a={a} />
            ))}
          </tbody>
        </table>
      </div>
      {accounts.hasMore ? (
        <div className="form-actions">
          <button
            type="button"
            className="key"
            onClick={accounts.loadMore}
            disabled={accounts.loadingMore}
            aria-busy={accounts.loadingMore}
          >
            {accounts.loadingMore ? 'Loading…' : 'Load more'}
          </button>
        </div>
      ) : null}
      {accounts.error ? <ProblemText problem={accounts.error} retry={accounts.loadMore} /> : null}
    </>
  );
}

function Row({ a }: { a: Account }) {
  return (
    <tr>
      <th scope="row">
        <Link href={`/accounts/${encodeURIComponent(a.id)}`}>{a.name}</Link>
      </th>
      <td className="num">{a.ledger}</td>
      <td className="num">{a.code}</td>
      <td className="num">
        <Money minor={a.debitsPosted} ledger={a.ledger} />
      </td>
      <td className="num">
        <Money minor={a.debitsPending} ledger={a.ledger} />
      </td>
      <td className="num">
        <Money minor={a.creditsPosted} ledger={a.ledger} />
      </td>
      <td className="num">
        <Money minor={a.creditsPending} ledger={a.ledger} />
      </td>
      <td className="num">
        <Money minor={netMinor(a.creditsPosted, a.debitsPosted)} ledger={a.ledger} />
        <div className="muted">
          pending <Money minor={netMinor(a.creditsPending, a.debitsPending)} ledger={a.ledger} />
        </div>
      </td>
      <td>
        <FlagCodes flags={a.flags} />
      </td>
    </tr>
  );
}
