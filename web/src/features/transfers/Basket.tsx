'use client';

import { Pane } from '@/components/Pane';
import { REJECTED, StatusTag, transferStatus, type Status } from '@/components/StatusTag';
import type { Account } from '@/lib/api/models';
import type { ApiProblem } from '@/lib/api/problem';
import { messageForCode } from '@/lib/api/result-codes';
import { shortId } from '@/lib/ids';
import { useLedgers } from '@/lib/ledgers';
import type { BatchItemResult } from './batch';
import styles from './Basket.module.css';
import {
  formatReturnCode,
  jobHeader,
  jobSummary,
  lineLabel,
  problemReturnCode,
  returnCode,
  type ReturnCode,
} from './jobLog';
import { MAX_BASKET, type BasketLine } from './ticket';

function accountName(accounts: Account[], id: string): string {
  return accounts.find((a) => a.id === id)?.name ?? shortId(id);
}

/** The lines added so far, submitted together as one linked chain. */
export function BasketTable({
  lines,
  accounts,
  onRemove,
  disabled,
}: {
  lines: BasketLine[];
  accounts: Account[];
  onRemove: (id: string) => void;
  disabled: boolean;
}) {
  const { format } = useLedgers();
  return (
    <Pane title={`Basket · ${lines.length}/${MAX_BASKET}`} bodyless>
      {lines.length === 0 ? (
        <p className="state">The basket is empty. Fill in the ticket and press “Add line”.</p>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <caption className="visually-hidden">Basket lines</caption>
            <thead>
              <tr>
                <th scope="col">Line</th>
                <th scope="col">Id</th>
                <th scope="col">Debit</th>
                <th scope="col">Credit</th>
                <th scope="col" className="num">
                  Amount
                </th>
                <th scope="col">Code</th>
                <th scope="col">Reference</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={l.id}>
                  <td>{i + 1}</td>
                  <td>
                    <code>{shortId(l.id)}</code>
                  </td>
                  <td>{accountName(accounts, l.debitAccountId)}</td>
                  <td>{accountName(accounts, l.creditAccountId)}</td>
                  <td className="num">{format(l.amount, l.ledger)}</td>
                  <td>{l.code}</td>
                  <td>{l.reference ?? '—'}</td>
                  <td>
                    <button
                      type="button"
                      className="key key--small"
                      disabled={disabled}
                      aria-label={`Remove line ${i + 1}`}
                      onClick={() => onRemove(l.id)}
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Pane>
  );
}

const POSTED: Status = { tone: 'good', glyph: '●', word: 'Posted' };
const ROLLED_BACK: Status = { tone: 'muted', glyph: '○', word: 'Rolled back' };
const UNCONFIRMED: Status = { tone: 'neutral', glyph: '◆', word: 'Unconfirmed' };

interface JobRow {
  index: number;
  id: string;
  rc: ReturnCode;
  code: string;
  detail: string | null;
  status: Status;
  /** True for the line whose own rejection stopped the chain. */
  culprit: boolean;
  amount: string;
  ledger: number;
  debitAccountId: string;
  creditAccountId: string;
}

function rowsFromResults(results: BatchItemResult[], lines: BasketLine[]): JobRow[] {
  return results.map((r) => {
    const line = lines[r.index];
    const rc = returnCode(r.code);
    const status =
      rc === 0
        ? r.transfer
          ? transferStatus(r.transfer)
          : POSTED
        : rc === 4
          ? ROLLED_BACK
          : rc === 12
            ? UNCONFIRMED
            : REJECTED;
    const src = r.transfer ?? line;
    return {
      index: r.index,
      id: r.id,
      rc,
      code: r.code,
      detail: r.detail,
      status,
      culprit: rc === 8,
      amount: src?.amount ?? '',
      ledger: src?.ledger ?? 0,
      debitAccountId: src?.debitAccountId ?? '',
      creditAccountId: src?.creditAccountId ?? '',
    };
  });
}

function rowsFromProblem(problem: ApiProblem, lines: BasketLine[]): JobRow[] {
  const rc = problemReturnCode(problem);
  return lines.map((l, index) => ({
    index,
    id: l.id,
    rc,
    code: problem.code,
    detail: null,
    status: rc === 12 ? UNCONFIRMED : REJECTED,
    culprit: false,
    amount: l.amount,
    ledger: l.ledger,
    debitAccountId: l.debitAccountId,
    creditAccountId: l.creditAccountId,
  }));
}

/**
 * The outcome of a linked basket as a batch job log: a header, one row per line with its
 * return code (see jobLog.ts), and a closing summary line. The summary sits inside the
 * page's polite result region, so it is announced.
 */
export function BasketJobLog({
  lines,
  accounts,
  submittedAt,
  outcome,
}: {
  lines: BasketLine[];
  accounts: Account[];
  submittedAt: Date;
  outcome: { results: BatchItemResult[] } | { problem: ApiProblem };
}) {
  const { format } = useLedgers();
  const rows =
    'results' in outcome
      ? rowsFromResults(outcome.results, lines)
      : rowsFromProblem(outcome.problem, lines);
  const summary =
    'results' in outcome
      ? jobSummary({ results: outcome.results })
      : jobSummary({ failedRc: problemReturnCode(outcome.problem), total: lines.length });
  const allApplied = rows.length > 0 && rows.every((r) => r.rc === 0);

  return (
    <div className={styles.job}>
      <p className={styles.banner}>{jobHeader(submittedAt, rows.length)}</p>
      <div className="table-wrap">
        <table className={`data ${styles.log}`}>
          <caption className="visually-hidden">Basket job log</caption>
          <thead>
            <tr>
              <th scope="col">Line</th>
              <th scope="col">Return code</th>
              <th scope="col">Status</th>
              <th scope="col">Code</th>
              <th scope="col" className="num">
                Amount
              </th>
              <th scope="col">Route</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={`${r.index}:${r.id}`}
                className={r.culprit ? styles.culprit : undefined}
                data-rc={r.rc}
              >
                <th scope="row" className={styles.line}>
                  {lineLabel(r.index)}
                  {r.culprit ? <span className="visually-hidden"> (failed line)</span> : null}
                </th>
                <td className={styles.rc}>{formatReturnCode(r.rc)}</td>
                <td>
                  <StatusTag status={r.status} />
                </td>
                <td>
                  {r.rc === 0 ? null : <code className={styles.code}>{r.code}</code>}
                  {r.rc === 0 ? null : (
                    <span className={styles.message}>{messageForCode(r.code, r.detail)}</span>
                  )}
                </td>
                <td className="num">{r.amount === '' ? '—' : format(r.amount, r.ledger)}</td>
                <td className={styles.route}>
                  {r.debitAccountId === '' ? (
                    '—'
                  ) : (
                    <>
                      {accountName(accounts, r.debitAccountId)}
                      <span aria-hidden="true">→</span>
                      <span className="visually-hidden"> to </span>
                      {accountName(accounts, r.creditAccountId)}
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={`${styles.banner} ${allApplied ? styles.ended : styles.failed}`}>{summary}</p>
    </div>
  );
}
