'use client';

import { useEffect, useRef } from 'react';
import type { Ledger, Transfer } from '@/lib/api/models';
import { useLedgers } from '@/lib/ledgers';
import { currencySymbol, formatMinor } from '@/lib/money';
import { useReceipt, type ReceiptNames } from '@/lib/receipt';
import { formatTimestamp } from '@/lib/time';
import { shortId } from '@/lib/ids';
import { transferStatus } from './StatusTag';
import styles from './Receipt.module.css';

const TITLE_MAX = 16;

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

/** One T-account as fixed-width lines: title(s), rule, DR/CR heads and one posting row. */
export function tAccountLines(titles: string[], debit: string, credit: string): string {
  const fit = titles.map((t) => truncate(t, TITLE_MAX));
  const longest = Math.max(0, ...fit.map((t) => t.length));
  // Width of one column: wide enough for the amount, the heads and the centred title.
  const w = Math.max(debit.length, credit.length, 2, Math.ceil((longest - 3) / 2));
  const full = 2 * w + 3;
  const centre = (t: string) => {
    const left = Math.floor((full - t.length) / 2);
    return (' '.repeat(left) + t).padEnd(full);
  };
  return [
    ...fit.map(centre),
    `${'─'.repeat(w + 1)}┬${'─'.repeat(w + 1)}`,
    `${'DR'.padStart(w)} │ ${'CR'.padEnd(w)}`,
    `${debit.padStart(w)} │ ${credit.padEnd(w)}`,
  ].join('\n');
}

/** "10.50" for a known ledger (no symbol: the T is narrow), the raw minor units otherwise. */
function bareAmount(minor: string, ledger: Ledger | undefined): string {
  if (!ledger) return minor;
  return formatMinor(minor, ledger.assetScale, ledger.currency).slice(
    currencySymbol(ledger.currency).length,
  );
}

function TAccounts({
  transfer,
  names,
  ledger,
}: {
  transfer: Transfer;
  names: ReceiptNames;
  ledger: Ledger | undefined;
}) {
  const amount = bareAmount(transfer.amount, ledger);
  const spoken = ledger
    ? `${amount} ${ledger.currency}`
    : `${amount} minor units (ledger ${transfer.ledger})`;
  const leg = (name: string | undefined, id: string) => ({
    titles: name ? [name.toUpperCase(), shortId(id)] : [`ACCT ${shortId(id)}`],
    said: name ? `${name} ${shortId(id)}` : `account ${shortId(id)}`,
  });
  const dr = leg(names.debit, transfer.debitAccountId);
  const cr = leg(names.credit, transfer.creditAccountId);
  return (
    <div className={styles.taccounts}>
      <p className="visually-hidden">
        {`Debit ${dr.said} ${spoken}; credit ${cr.said} ${spoken}.`}
      </p>
      <div className={styles.art} aria-hidden="true">
        <pre className={styles.t}>{tAccountLines(dr.titles, amount, '')}</pre>
        <pre className={styles.t}>{tAccountLines(cr.titles, '', amount)}</pre>
      </div>
      <p className={styles.caption}>DEBITS = CREDITS ● BALANCED</p>
    </div>
  );
}

/**
 * The dot-matrix receipt for a posted transfer. It "prints" (a stepped reveal) unless the user
 * prefers reduced motion, then waits to be torn off. It is a labelled region, not a modal:
 * focus moves to its Tear-off key so keyboard users can dismiss it, then returns.
 */
export function ReceiptDock() {
  const { current, names, tear } = useReceipt();
  const { format, get } = useLedgers();
  const tearRef = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<Element | null>(null);

  useEffect(() => {
    if (!current) return;
    returnTo.current = document.activeElement;
    tearRef.current?.focus();
  }, [current]);

  if (!current) return null;

  const onTear = () => {
    tear();
    const el = returnTo.current;
    if (el instanceof HTMLElement && el.isConnected) el.focus();
  };

  const status = transferStatus(current);
  return (
    <div className="receipt-dock">
      <section
        className="receipt"
        data-printing="true"
        aria-labelledby="receipt-title"
        onKeyDown={(e) => {
          if (e.key === 'Escape') onTear();
        }}
      >
        <h2 id="receipt-title">Ledger/Core receipt</h2>
        <p style={{ textAlign: 'center', margin: 0 }}>{formatTimestamp(current.timestamp)}</p>
        <hr className="receipt__rule" />
        <p className="receipt__amount">{format(current.amount, current.ledger)}</p>
        <dl className="kv">
          <dt>Status</dt>
          <dd>{status.word}</dd>
          <dt>Transfer</dt>
          <dd title={current.id}>{shortId(current.id)}</dd>
          <dt>Debit</dt>
          <dd title={current.debitAccountId}>{shortId(current.debitAccountId)}</dd>
          <dt>Credit</dt>
          <dd title={current.creditAccountId}>{shortId(current.creditAccountId)}</dd>
          <dt>Seq</dt>
          <dd>{current.seq}</dd>
          {current.reference ? (
            <>
              <dt>Ref</dt>
              <dd>{current.reference}</dd>
            </>
          ) : null}
        </dl>
        <hr className="receipt__rule" />
        <TAccounts transfer={current} names={names} ledger={get(current.ledger)} />
        <hr className="receipt__rule" />
        <p style={{ textAlign: 'center', margin: 0 }}>*** End of receipt ***</p>
        <div className="receipt__close">
          <button ref={tearRef} type="button" className="key key--small" onClick={onTear}>
            Tear off receipt
          </button>
        </div>
      </section>
    </div>
  );
}
