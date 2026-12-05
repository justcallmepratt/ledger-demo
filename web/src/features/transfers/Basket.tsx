'use client';

import { Pane } from '@/components/Pane';
import { REJECTED, StatusTag, transferStatus, type Status } from '@/components/StatusTag';
import type { Account } from '@/lib/api/models';
import { messageForCode } from '@/lib/api/result-codes';
import { shortId } from '@/lib/ids';
import { useLedgers } from '@/lib/ledgers';
import { isBatchSuccess, type BatchItemResult } from './batch';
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

/** One row per basket line: posted, or REJECTED with the item's own code. */
export function BasketResults({
  results,
  lines,
}: {
  results: BatchItemResult[];
  lines: BasketLine[];
}) {
  const { format } = useLedgers();
  return (
    <div className="table-wrap">
      <table className="data">
        <caption className="visually-hidden">Basket results</caption>
        <thead>
          <tr>
            <th scope="col">Line</th>
            <th scope="col">Id</th>
            <th scope="col" className="num">
              Amount
            </th>
            <th scope="col">Status</th>
            <th scope="col">Result</th>
          </tr>
        </thead>
        <tbody>
          {results.map((r) => {
            const line = lines[r.index];
            const ok = isBatchSuccess(r.code);
            const status = ok ? (r.transfer ? transferStatus(r.transfer) : POSTED) : REJECTED;
            return (
              <tr key={`${r.index}:${r.id}`}>
                <td>{r.index + 1}</td>
                <td>
                  <code>{shortId(r.id)}</code>
                </td>
                <td className="num">
                  {r.transfer
                    ? format(r.transfer.amount, r.transfer.ledger)
                    : line
                      ? format(line.amount, line.ledger)
                      : '—'}
                </td>
                <td>
                  <StatusTag status={status} />
                </td>
                <td>
                  {messageForCode(r.code, r.detail)} <code>{r.code}</code>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
