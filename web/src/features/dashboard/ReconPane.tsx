'use client';

import Link from 'next/link';
import { Loading } from '@/components/Loading';
import { Money } from '@/components/Money';
import { Pane } from '@/components/Pane';
import { ProblemText } from '@/components/ProblemText';
import { StatusTag, type Status } from '@/components/StatusTag';
import type { Reconciliation } from '@/lib/api/models';
import { shortId } from '@/lib/ids';
import { useLedgers } from '@/lib/ledgers';
import { useRecon } from '@/lib/recon';
import { formatTimestamp } from '@/lib/time';

const BALANCED: Status = { tone: 'good', glyph: '●', word: 'Balanced' };
const MISMATCH: Status = { tone: 'bad', glyph: '✕', word: 'Mismatch' };

/** The overall verdict: balanced, or how many account counters disagree. */
export function reconStatus(r: Reconciliation): Status {
  const n = r.accountMismatches.length;
  if (r.balanced && n === 0) return BALANCED;
  if (n === 0) return { tone: 'bad', glyph: '✕', word: 'Not balanced' };
  return { tone: 'bad', glyph: '✕', word: `${n} mismatch${n === 1 ? '' : 'es'}` };
}

/** The reconciliation report from the shared recon check, with a key to run it again. */
export function ReconPane() {
  const { result, checking, error, check } = useRecon();
  return (
    <Pane
      title="Reconciliation"
      actions={
        <button
          type="button"
          className="key key--small"
          onClick={check}
          disabled={checking}
          aria-busy={checking}
        >
          {checking ? 'Checking…' : 'Check now'}
        </button>
      }
    >
      <div aria-live="polite">
        {error ? (
          <div className="state state--error">
            <p style={{ margin: 0 }}>The reconciliation check failed.</p>
            <ProblemText problem={error} retry={check} />
          </div>
        ) : null}
        {result ? <Report r={result} /> : error ? null : <Loading what="reconciliation" />}
      </div>
    </Pane>
  );
}

function Report({ r }: { r: Reconciliation }) {
  const { get } = useLedgers();
  const status = reconStatus(r);
  const ok = status === BALANCED;
  return (
    <div className="stack">
      <p style={{ margin: 0 }}>
        <StatusTag status={status} />{' '}
        {ok
          ? 'Total debits equal total credits in every ledger.'
          : 'The books do not add up. See below.'}
      </p>
      <p className="muted" style={{ margin: 0 }}>
        Checked <time dateTime={r.checkedAt}>{formatTimestamp(r.checkedAt)}</time>
      </p>
      <div className="table-wrap" tabIndex={0} role="region" aria-label="Per-ledger totals">
        <table className="data">
          <caption>Posted and pending totals per ledger</caption>
          <thead>
            <tr>
              <th scope="col">Ledger</th>
              <th scope="col" className="num">
                Debits posted
              </th>
              <th scope="col" className="num">
                Credits posted
              </th>
              <th scope="col" className="num">
                Debits pending
              </th>
              <th scope="col" className="num">
                Credits pending
              </th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {r.ledgers.map((l) => {
              const currency = get(l.ledger)?.currency;
              return (
                <tr key={l.ledger}>
                  <th scope="row">{currency ? `${currency} (${l.ledger})` : l.ledger}</th>
                  <td className="num">
                    <Money minor={l.debitsPosted} ledger={l.ledger} />
                  </td>
                  <td className="num">
                    <Money minor={l.creditsPosted} ledger={l.ledger} />
                  </td>
                  <td className="num">
                    <Money minor={l.debitsPending} ledger={l.ledger} />
                  </td>
                  <td className="num">
                    <Money minor={l.creditsPending} ledger={l.ledger} />
                  </td>
                  <td>
                    <StatusTag status={l.balanced ? BALANCED : MISMATCH} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {r.accountMismatches.length > 0 ? (
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Account mismatches">
          <table className="data">
            <caption>
              Accounts whose stored counters differ from the recomputed ones (minor units)
            </caption>
            <thead>
              <tr>
                <th scope="col">Account</th>
                <th scope="col">Counter</th>
                <th scope="col" className="num">
                  Stored
                </th>
                <th scope="col" className="num">
                  Recomputed
                </th>
              </tr>
            </thead>
            <tbody>
              {r.accountMismatches.map((m, i) => (
                <tr key={`${m.accountId}-${m.field}-${i}`}>
                  <th scope="row">
                    <Link href={`/accounts/${encodeURIComponent(m.accountId)}`} title={m.accountId}>
                      {shortId(m.accountId)}
                    </Link>
                  </th>
                  <td>{m.field}</td>
                  <td className="num">{m.stored}</td>
                  <td className="num">{m.recomputed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
