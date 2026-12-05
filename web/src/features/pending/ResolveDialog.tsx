'use client';

import { useState } from 'react';
import { ProblemText } from '@/components/ProblemText';
import { api } from '@/lib/api/client';
import type { Transfer, Written } from '@/lib/api/models';
import { ApiProblem } from '@/lib/api/problem';
import { newUuid, shortId } from '@/lib/ids';
import { useLedgers } from '@/lib/ledgers';
import { MoneyParseError, compareMinor, parseMajor } from '@/lib/money';
import { buildResolution, isStaleHold, type PendingAction } from './resolution';
import { TerminalDialog } from './TerminalDialog';

/** One idempotency key per (action, pending transfer, amount typed): a retry reuses it. */
export function idKey(action: PendingAction, pendingId: string, amountText: string): string {
  return `${action}:${pendingId}:${amountText.trim()}`;
}

export function ResolveDialog({
  action,
  transfer,
  ids,
  rememberId,
  onResolved,
  onStale,
  onClose,
  fallbackFocus,
}: {
  action: PendingAction;
  transfer: Transfer;
  /** Ids already used, by idKey. Kept by the page so reopening the dialog reuses them. */
  ids: Readonly<Record<string, string>>;
  rememberId: (key: string, id: string) => void;
  onResolved: (result: Written<Transfer>, key: string) => void;
  /** The server says the hold is already resolved or gone. */
  onStale: () => void;
  onClose: () => void;
  fallbackFocus?: React.RefObject<HTMLElement | null>;
}) {
  const ledgers = useLedgers();
  const [amount, setAmount] = useState('');
  const [amountError, setAmountError] = useState<string | null>(null);
  const [problem, setProblem] = useState<ApiProblem | null>(null);
  const [busy, setBusy] = useState(false);

  const isPost = action === 'post';
  const key = idKey(action, transfer.id, isPost ? amount : '');
  const held = ledgers.format(transfer.amount, transfer.ledger);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;

    // "0" is a full post, and what a void always carries (API.md).
    let amountMinor = '0';
    if (isPost && amount.trim() !== '') {
      const scale = ledgers.get(transfer.ledger)?.assetScale;
      if (scale === undefined) {
        setAmountError('The ledger is not loaded yet. Try again in a moment.');
        return;
      }
      try {
        amountMinor = parseMajor(amount, scale);
      } catch (err) {
        if (err instanceof MoneyParseError) {
          setAmountError(err.message);
          return;
        }
        throw err;
      }
      if (compareMinor(amountMinor, transfer.amount) > 0) {
        setAmountError(`The amount is more than the ${held} held.`);
        return;
      }
    }

    const id = ids[key] ?? newUuid();
    rememberId(key, id);
    setBusy(true);
    setProblem(null);
    api.createTransfer(buildResolution(action, id, transfer.id, amountMinor)).then(
      (result) => {
        setBusy(false);
        onResolved(result, key);
      },
      (err: unknown) => {
        const p = ApiProblem.from(err);
        setBusy(false);
        setProblem(p);
        if (isStaleHold(p.code)) onStale();
      },
    );
  };

  const verb = isPost ? 'Post' : 'Void';
  const describedBy = ['pa-amount-hint', amountError ? 'pa-amount-error' : null]
    .filter(Boolean)
    .join(' ');

  return (
    <TerminalDialog
      title={`${verb} pending transfer`}
      onClose={onClose}
      fallbackFocus={fallbackFocus}
    >
      <form className="stack" onSubmit={submit} noValidate>
        <p style={{ margin: 0 }}>
          Transfer <code>{shortId(transfer.id)}</code> holds <span className="num">{held}</span>.
        </p>
        {isPost ? (
          <div className="field">
            <label htmlFor="pa-amount">Amount to post (optional)</label>
            <input
              id="pa-amount"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={amount}
              aria-invalid={amountError ? true : undefined}
              aria-describedby={describedBy}
              onChange={(e) => {
                setAmount(e.target.value);
                setAmountError(null);
              }}
            />
            <span id="pa-amount-hint" className="field__hint">
              Empty posts the full amount. A smaller amount posts that part and releases the rest.
            </span>
            {amountError ? (
              <span id="pa-amount-error" className="field__error">
                {amountError}
              </span>
            ) : null}
          </div>
        ) : (
          <p className="muted" style={{ margin: 0 }}>
            The hold goes back to the debit account. This cannot be undone.
          </p>
        )}
        <p className="muted" style={{ margin: 0 }}>
          Action id (idempotency key): <code>{ids[key] ?? 'new id on send'}</code>
        </p>

        <div aria-live="polite" aria-atomic="true">
          {problem ? (
            <div className="stack" style={{ gap: 'var(--space-1)' }}>
              <p style={{ margin: 0 }}>{isPost ? 'Not posted.' : 'Not voided.'}</p>
              <ProblemText problem={problem} />
              {problem.retryable ? (
                <p className="muted" style={{ margin: 0 }}>
                  Safe to retry: the same id is sent, so it is applied at most once.
                </p>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="form-actions">
          <button
            type="submit"
            className={isPost ? 'key key--go' : 'key key--stop'}
            disabled={busy}
            aria-busy={busy || undefined}
          >
            {busy ? 'Sending…' : `${verb} transfer`}
          </button>
          <button type="button" className="key" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </TerminalDialog>
  );
}
