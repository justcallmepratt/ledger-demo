import type { Account, Ledger, Transfer, TransferCreate } from '@/lib/api/models';
import { messageForCode } from '@/lib/api/result-codes';
import { compareMinor, MoneyParseError, parseMajor } from '@/lib/money';

/** Free-text reference limit (API.md). */
export const MAX_REFERENCE = 64;
/** `timeoutSeconds` is 0–31 536 000 (one year) per API.md; 0 means no expiry. */
export const MAX_TIMEOUT_SECONDS = 31_536_000;
export const MAX_CODE = 65_535;
/** A batch holds 1–100 transfers. */
export const MAX_BASKET = 100;

export type Mode = 'single' | 'pending' | 'resolve' | 'basket';

export const MODES: readonly { value: Mode; label: string }[] = [
  { value: 'single', label: 'Single' },
  { value: 'pending', label: 'Pending' },
  { value: 'resolve', label: 'Post / Void' },
  { value: 'basket', label: 'Basket' },
];

export function isMode(v: string | null): v is Mode {
  return MODES.some((m) => m.value === v);
}

/** Every input on the ticket, as typed. */
export interface TicketValues {
  debit: string;
  credit: string;
  amount: string;
  code: string;
  reference: string;
  timeout: string;
  pendingId: string;
}

export type FieldName = keyof TicketValues;
export type Errors = Partial<Record<FieldName, string>>;

export const EMPTY_TICKET: TicketValues = {
  debit: '',
  credit: '',
  amount: '',
  code: '1',
  reference: '',
  timeout: '0',
  pendingId: '',
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(v: string): boolean {
  return UUID_RE.test(v.trim());
}

/** Credit candidates: same ledger as the debit account, minus the debit account itself. */
export function creditOptions(accounts: Account[], debitId: string): Account[] {
  const debit = accounts.find((a) => a.id === debitId);
  return debit ? accounts.filter((a) => a.ledger === debit.ledger && a.id !== debit.id) : accounts;
}

export function accountLabel(a: Account): string {
  return `${a.name} · ledger ${a.ledger} · code ${a.code}`;
}

/** A whole number within [min, max], with the wording the Angular form used. */
function wholeNumberError(value: string, label: string, min: number, max: number): string | null {
  const v = value.trim();
  if (v === '') return `${label} is required.`;
  if (!/^-?\d+$/.test(v)) {
    return label === 'Timeout'
      ? 'Timeout must be a whole number of seconds.'
      : `${label} must be a whole number.`;
  }
  // Codes and timeouts are small counters, not money: Number is exact here.
  const n = Number(v);
  if (n < min) return `${label} must be at least ${min}.`;
  if (n > max) return `${label} must be at most ${max}.`;
  return null;
}

function amountError(amount: string, scale: number | null): string | null {
  if (amount.trim() === '') return 'Amount is required.';
  if (scale === null) return 'Choose a debit account first so the currency is known.';
  try {
    parseMajor(amount, scale);
    return null;
  } catch (e) {
    if (e instanceof MoneyParseError) return e.message;
    throw e;
  }
}

function referenceError(reference: string): string | null {
  return reference.trim().length > MAX_REFERENCE
    ? `Reference must have at most ${MAX_REFERENCE} characters.`
    : null;
}

/** The ledger (and so the asset scale) a ticket's amount is in: the debit account's. */
export function debitLedger(
  values: TicketValues,
  accounts: Account[],
  ledgerOf: (id: number) => Ledger | undefined,
): Ledger | null {
  const debit = accounts.find((a) => a.id === values.debit);
  return debit ? (ledgerOf(debit.ledger) ?? null) : null;
}

/** Errors for a single or pending transfer, or for a basket line (no timeout). */
export function validateTransfer(
  values: TicketValues,
  scale: number | null,
  withTimeout: boolean,
): Errors {
  const errors: Errors = {};
  if (values.debit === '') errors.debit = 'Debit account is required.';
  if (values.credit === '') errors.credit = 'Credit account is required.';
  else if (values.credit === values.debit) {
    errors.credit = messageForCode('accounts_must_be_different');
  }
  const amount = amountError(values.amount, scale);
  if (amount) errors.amount = amount;
  const code = wholeNumberError(values.code, 'Code', 1, MAX_CODE);
  if (code) errors.code = code;
  const reference = referenceError(values.reference);
  if (reference) errors.reference = reference;
  if (withTimeout) {
    const timeout = wholeNumberError(values.timeout, 'Timeout', 0, MAX_TIMEOUT_SECONDS);
    if (timeout) errors.timeout = timeout;
  }
  return errors;
}

/** What the pending-transfer lookup has found for the id in the Post / Void ticket. */
export type PendingLookup =
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'found'; transfer: Transfer }
  | { state: 'missing'; code: string };

/** Why a looked-up transfer cannot be posted or voided, or null when it can. */
export function unresolvableReason(t: Transfer): string | null {
  if (!t.flags.pending) return messageForCode('pending_transfer_not_pending');
  switch (t.pendingStatus) {
    case 'POSTED':
      return messageForCode('pending_transfer_already_posted');
    case 'VOIDED':
      return messageForCode('pending_transfer_already_voided');
    case 'EXPIRED':
      return messageForCode('pending_transfer_expired');
    default:
      return null;
  }
}

/** Errors for a post (amount optional: blank posts the full amount) or a void (no amount). */
export function validateResolve(
  values: TicketValues,
  action: 'post' | 'void',
  lookup: PendingLookup,
  scale: number | null,
): Errors {
  const errors: Errors = {};
  const id = values.pendingId.trim();
  if (id === '') errors.pendingId = 'Pending transfer id is required.';
  else if (!isUuid(id)) errors.pendingId = 'Enter the full transfer id, e.g. 3f2b…-….';
  else if (lookup.state === 'missing') errors.pendingId = messageForCode(lookup.code);
  else if (lookup.state === 'found') {
    const reason = unresolvableReason(lookup.transfer);
    if (reason) errors.pendingId = reason;
  }
  const reference = referenceError(values.reference);
  if (reference) errors.reference = reference;
  if (action === 'post' && values.amount.trim() !== '') {
    if (lookup.state !== 'found' || scale === null) {
      errors.amount = 'Look up the pending transfer first so the currency is known.';
    } else {
      try {
        const minor = parseMajor(values.amount, scale);
        if (compareMinor(minor, lookup.transfer.amount) > 0) {
          errors.amount = messageForCode('exceeds_pending_transfer_amount');
        }
      } catch (e) {
        if (!(e instanceof MoneyParseError)) throw e;
        errors.amount = e.message;
      }
    }
  }
  return errors;
}

function trimmedReference(reference: string): string | null {
  const r = reference.trim();
  return r === '' ? null : r;
}

/** Body for a single or pending transfer. Call only after validateTransfer passed. */
export function transferBody(
  id: string,
  values: TicketValues,
  ledger: Ledger,
  pending: boolean,
): TransferCreate {
  return {
    id,
    debitAccountId: values.debit,
    creditAccountId: values.credit,
    amount: parseMajor(values.amount, ledger.assetScale),
    ledger: ledger.id,
    code: Number(values.code.trim()),
    flags: { pending },
    timeoutSeconds: pending ? Number(values.timeout.trim()) : 0,
    reference: trimmedReference(values.reference),
  };
}

/** Body for a post or void. A blank post amount and every void send "0" (the full amount). */
export function resolveBody(
  id: string,
  values: TicketValues,
  action: 'post' | 'void',
  scale: number | null,
): TransferCreate {
  const amount =
    action === 'post' && values.amount.trim() !== '' && scale !== null
      ? parseMajor(values.amount, scale)
      : '0';
  return {
    id,
    pendingId: values.pendingId.trim(),
    amount,
    flags: action === 'post' ? { postPendingTransfer: true } : { voidPendingTransfer: true },
    reference: trimmedReference(values.reference),
  };
}

/** One line of a linked basket, already validated and converted to minor units. */
export interface BasketLine {
  id: string;
  debitAccountId: string;
  creditAccountId: string;
  amount: string;
  ledger: number;
  code: number;
  reference: string | null;
}

export function basketLine(id: string, values: TicketValues, ledger: Ledger): BasketLine {
  return {
    id,
    debitAccountId: values.debit,
    creditAccountId: values.credit,
    amount: parseMajor(values.amount, ledger.assetScale),
    ledger: ledger.id,
    code: Number(values.code.trim()),
    reference: trimmedReference(values.reference),
  };
}

/** The basket as one linked chain: every line but the last carries `linked`. */
export function basketBodies(lines: BasketLine[]): TransferCreate[] {
  return lines.map((l, i) => ({ ...l, flags: { linked: i < lines.length - 1 } }));
}
