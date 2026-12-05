'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { ProblemText } from '@/components/ProblemText';
import { api } from '@/lib/api/client';
import type { Account } from '@/lib/api/models';
import { ApiProblem } from '@/lib/api/problem';
import { newUuid } from '@/lib/ids';
import { useLedgers } from '@/lib/ledgers';
import { useNotices } from '@/lib/notices';

export const NAME_MAX = 100;
export const CODE_MAX = 65535;

type FieldName = 'name' | 'ledger' | 'code';

interface Values {
  name: string;
  ledger: string;
  code: string;
}

/** Client-side checks, in the wording the Angular form used. */
export function validate(v: Values): Partial<Record<FieldName, string>> {
  const errors: Partial<Record<FieldName, string>> = {};
  const name = v.name.trim();
  if (name === '') errors.name = 'Name is required.';
  else if (name.length > NAME_MAX) errors.name = `Name must have at most ${NAME_MAX} characters.`;
  if (v.ledger === '') errors.ledger = 'Ledger is required.';
  const code = v.code.trim();
  if (code === '') errors.code = 'Code is required.';
  else if (!/^-?\d+$/.test(code)) errors.code = 'Code must be a whole number.';
  else if (Number(code) < 1) errors.code = 'Code must be at least 1.';
  else if (Number(code) > CODE_MAX) errors.code = `Code must be at most ${CODE_MAX}.`;
  return errors;
}

/**
 * The New-account form in a native modal <dialog>. The account id (the idempotency key) is
 * generated when the dialog opens and reused on every retry, so a retry after a network error
 * cannot create the account twice. Mount it to open it; unmounting closes it and returns focus.
 */
export function NewAccountDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (account: Account, replay: boolean) => void;
}) {
  const ids = useId();
  const fid = (f: string) => `${ids}-${f}`;
  const { ledgers, loaded, error: ledgerError, reload } = useLedgers();
  const notices = useNotices();

  const [accountId, setAccountId] = useState(newUuid);
  const [name, setName] = useState('');
  const [ledgerChoice, setLedgerChoice] = useState<string | null>(null);
  const [code, setCode] = useState('1');
  const [flags, setFlags] = useState({
    debitsMustNotExceedCredits: false,
    creditsMustNotExceedDebits: false,
    history: false,
  });
  const [touched, setTouched] = useState<Partial<Record<FieldName, boolean>>>({});
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<ApiProblem | null>(null);

  const dialogRef = useRef<HTMLDialogElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const alive = useRef(true);

  // The first ledger is preselected until the user picks one.
  const ledger = ledgerChoice ?? (ledgers[0] ? String(ledgers[0].id) : '');
  const values: Values = { name, ledger, code };
  const clientErrors = validate(values);
  const serverErrors: Partial<Record<FieldName, string>> = {};
  for (const fe of problem?.errors ?? []) {
    if (fe.field === 'name' || fe.field === 'ledger' || fe.field === 'code') {
      serverErrors[fe.field] ??= fe.message;
    }
  }
  const errorFor = (f: FieldName): string | null =>
    touched[f] || submitted ? (clientErrors[f] ?? serverErrors[f] ?? null) : null;
  const conflict = problem?.status === 409;

  useEffect(() => {
    alive.current = true;
    const dialog = dialogRef.current;
    const opener = document.activeElement;
    if (dialog && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    }
    nameRef.current?.focus();
    return () => {
      alive.current = false;
      if (dialog?.open && typeof dialog.close === 'function') dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  const describedBy = (f: FieldName, hasHint: boolean) =>
    [hasHint ? fid(`${f}-hint`) : null, errorFor(f) ? fid(`${f}-error`) : null]
      .filter((x) => x !== null)
      .join(' ') || undefined;

  const blur = (f: FieldName) => () => setTouched((t) => (t[f] ? t : { ...t, [f]: true }));

  const newId = () => {
    setAccountId(newUuid());
    setProblem(null);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (busy) return;
    const firstInvalid = (['name', 'ledger', 'code'] as const).find((f) => clientErrors[f]);
    if (firstInvalid) {
      document.getElementById(fid(firstInvalid))?.focus();
      return;
    }
    setBusy(true);
    setProblem(null);
    api
      .createAccount({
        id: accountId,
        ledger: Number(ledger),
        code: Number(code.trim()),
        name: name.trim(),
        flags,
      })
      .then(
        ({ value, replay }) => {
          if (replay) {
            notices.info(
              `Account "${value.name}" already existed with the same fields. Nothing changed.`,
              'exists',
            );
          } else {
            notices.success(`Account "${value.name}" created.`, 'created');
          }
          if (alive.current) setBusy(false);
          onCreated(value, replay);
        },
        (err: unknown) => {
          if (!alive.current) return;
          setBusy(false);
          setProblem(ApiProblem.from(err));
        },
      );
  };

  const flag = (key: keyof typeof flags) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const checked = e.target.checked;
    setFlags((f) => ({ ...f, [key]: checked }));
  };

  const nameError = errorFor('name');
  const ledgerErr = errorFor('ledger');
  const codeError = errorFor('code');

  return (
    // Escape fires `cancel` on a modal dialog; the keydown handler covers non-modal fallbacks.
    <dialog
      ref={dialogRef}
      className="terminal-dialog"
      aria-labelledby={fid('title')}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="pane" style={{ border: 0 }}>
        <div className="pane__head">
          <h2 id={fid('title')}>New account</h2>
          <button type="button" className="key key--small" onClick={onClose}>
            Close<span className="visually-hidden"> dialog</span>
          </button>
        </div>
        <form className="pane__body" onSubmit={submit} noValidate>
          <div className="field">
            <label htmlFor={fid('name')}>Name</label>
            <input
              ref={nameRef}
              id={fid('name')}
              type="text"
              autoComplete="off"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={blur('name')}
              aria-invalid={nameError ? true : undefined}
              aria-describedby={describedBy('name', true)}
            />
            <p className="field__hint" id={fid('name-hint')}>
              1 to {NAME_MAX} characters.
            </p>
            {nameError ? (
              <p className="field__error" id={fid('name-error')}>
                {nameError}
              </p>
            ) : null}
          </div>

          <div className="field">
            <label htmlFor={fid('ledger')}>Ledger</label>
            <select
              id={fid('ledger')}
              value={ledger}
              onChange={(e) => setLedgerChoice(e.target.value)}
              onBlur={blur('ledger')}
              aria-invalid={ledgerErr ? true : undefined}
              aria-describedby={describedBy('ledger', false)}
            >
              <option value="" disabled>
                {loaded ? 'Select a ledger' : 'Loading ledgers…'}
              </option>
              {ledgers.map((l) => (
                <option key={l.id} value={String(l.id)}>
                  {l.currency} ({l.id})
                </option>
              ))}
            </select>
            {ledgerErr ? (
              <p className="field__error" id={fid('ledger-error')}>
                {ledgerErr}
              </p>
            ) : null}
            {ledgerError && !loaded ? <ProblemText problem={ledgerError} retry={reload} /> : null}
          </div>

          <div className="field">
            <label htmlFor={fid('code')}>Code</label>
            <input
              id={fid('code')}
              type="number"
              inputMode="numeric"
              min={1}
              max={CODE_MAX}
              step={1}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              onBlur={blur('code')}
              aria-invalid={codeError ? true : undefined}
              aria-describedby={describedBy('code', true)}
            />
            <p className="field__hint" id={fid('code-hint')}>
              Your own category, 1 to {CODE_MAX}.
            </p>
            {codeError ? (
              <p className="field__error" id={fid('code-error')}>
                {codeError}
              </p>
            ) : null}
          </div>

          <fieldset>
            <legend>Flags</legend>
            <FlagCheck
              id={fid('dr')}
              checked={flags.debitsMustNotExceedCredits}
              onChange={flag('debitsMustNotExceedCredits')}
              label="Debits must not exceed credits [DR≤CR]"
              hint="Rejects transfers that would overdraw this account as the debit side."
            />
            <FlagCheck
              id={fid('cr')}
              checked={flags.creditsMustNotExceedDebits}
              onChange={flag('creditsMustNotExceedDebits')}
              label="Credits must not exceed debits [CR≤DR]"
              hint="Rejects transfers that would push this account's credits above its debits."
            />
            <FlagCheck
              id={fid('hist')}
              checked={flags.history}
              onChange={flag('history')}
              label="Keep balance history [HIST]"
              hint="Records a balance snapshot after every transfer touching the account."
            />
          </fieldset>

          <p className="muted" style={{ margin: 0 }}>
            Account id (idempotency key): <code data-testid="account-id">{accountId}</code>
          </p>

          <div aria-live="polite">
            {problem ? (
              <div className="state state--error" style={{ paddingInline: 0 }}>
                <p style={{ margin: 0 }}>
                  <strong>{conflict ? 'Conflict' : 'Account not created'}</strong>
                </p>
                <ProblemText problem={problem} />
                {problem.retryable ? (
                  <p className="muted" style={{ margin: 0 }}>
                    Safe to retry: the same account id is sent, so it cannot be created twice.
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="form-actions">
            <button type="submit" className="key key--go" disabled={busy} aria-busy={busy}>
              {busy ? 'Creating…' : 'Create account'}
            </button>
            {conflict ? (
              <button type="button" className="key" onClick={newId}>
                Use a new id
              </button>
            ) : null}
            <button type="button" className="key" onClick={onClose}>
              Cancel
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}

function FlagCheck({
  id,
  checked,
  onChange,
  label,
  hint,
}: {
  id: string;
  checked: boolean;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  label: string;
  hint: string;
}) {
  return (
    <div className="check">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={onChange}
        aria-describedby={`${id}-hint`}
      />
      <div>
        <label htmlFor={id}>{label}</label>
        <p className="field__hint" id={`${id}-hint`} style={{ margin: 0 }}>
          {hint}
        </p>
      </div>
    </div>
  );
}
