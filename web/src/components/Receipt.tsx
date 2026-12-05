'use client';

import { useEffect, useRef } from 'react';
import { useLedgers } from '@/lib/ledgers';
import { useReceipt } from '@/lib/receipt';
import { formatTimestamp } from '@/lib/time';
import { shortId } from '@/lib/ids';
import { transferStatus } from './StatusTag';

/**
 * The dot-matrix receipt for a posted transfer. It "prints" (a stepped reveal) unless the user
 * prefers reduced motion, then waits to be torn off. It is a labelled region, not a modal:
 * focus moves to its Tear-off key so keyboard users can dismiss it, then returns.
 */
export function ReceiptDock() {
  const { current, tear } = useReceipt();
  const { format } = useLedgers();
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
