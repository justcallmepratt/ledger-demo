/**
 * In-browser, TigerBeetle-style double-entry engine for the public demo (no backend).
 *
 * A faithful port of the backend's rules (ledger-domain TransferEngine + ledger-service
 * TransferService/AccountService, see docs/API.md and docs/ARCHITECTURE.md "Domain rules"):
 * validation order, result codes, two-phase transfers, linked chains, idempotency, balance
 * history, keyset cursors, reconciliation and pending expiry. Pure: no DOM, no storage, no
 * timers. Time and id generation are injected so the seed is deterministic.
 *
 * Money is BigInt minor units only. Wire values (Account, Transfer, ...) use the DTOs of
 * lib/api/models.ts, so amounts and counters leave this module as decimal strings.
 */
import type {
  Account,
  AccountFlags,
  ActivityItem,
  ActivityType,
  BalanceSnapshot,
  FieldError,
  Ledger,
  LedgerReconciliation,
  Page,
  PendingStatus,
  Reconciliation,
  AccountMismatch,
  Transfer,
  TransferFlags,
} from '../api/models';

/** Largest signed 64-bit value: the counter and amount limit of the real ledger. */
export const MAX_I64 = 9223372036854775807n;
export const MAX_LIMIT = 200;
export const DEFAULT_LIMIT = 50;
export const MAX_TIMEOUT_SECONDS = 31_536_000;
/** The backend keeps this many activity rows (ledger.activity.keep). */
export const ACTIVITY_KEEP = 1000;
export const NIL_UUID = '00000000-0000-0000-0000-000000000000';

// ---------------------------------------------------------------- errors

/** An HTTP-level failure, rendered by demo-fetch as RFC 9457 problem+json. */
export class DemoApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    detail: string,
    readonly errors: FieldError[] = [],
  ) {
    super(detail);
    this.name = 'DemoApiError';
  }

  static invalid(field: string, message: string): DemoApiError {
    return new DemoApiError(400, 'invalid_request', 'Request validation failed', [
      { field, message },
    ]);
  }
}

// ---------------------------------------------------------------- result codes

export type ResultCode =
  | 'created'
  | 'exists'
  | 'exists_with_different_fields'
  | 'id_must_not_be_nil'
  | 'flags_are_mutually_exclusive'
  | 'amount_must_be_positive'
  | 'accounts_must_be_different'
  | 'pending_id_required'
  | 'pending_id_must_be_null'
  | 'timeout_reserved_for_pending'
  | 'linked_not_allowed'
  | 'debit_account_not_found'
  | 'credit_account_not_found'
  | 'pending_transfer_not_found'
  | 'ledger_must_match'
  | 'transfer_must_have_same_ledger_as_accounts'
  | 'pending_transfer_not_pending'
  | 'pending_transfer_already_posted'
  | 'pending_transfer_already_voided'
  | 'pending_transfer_expired'
  | 'pending_transfer_has_different_debit_account_id'
  | 'pending_transfer_has_different_credit_account_id'
  | 'pending_transfer_has_different_ledger'
  | 'pending_transfer_has_different_code'
  | 'pending_transfer_has_different_amount'
  | 'exceeds_pending_transfer_amount'
  | 'debit_account_closed'
  | 'credit_account_closed'
  | 'exceeds_credits'
  | 'exceeds_debits'
  | 'overflows_balance'
  | 'linked_event_failed'
  | 'linked_event_chain_open';

const INVALID = new Set<ResultCode>([
  'id_must_not_be_nil',
  'flags_are_mutually_exclusive',
  'amount_must_be_positive',
  'accounts_must_be_different',
  'pending_id_required',
  'pending_id_must_be_null',
  'timeout_reserved_for_pending',
  'linked_not_allowed',
]);
const NOT_FOUND = new Set<ResultCode>([
  'debit_account_not_found',
  'credit_account_not_found',
  'pending_transfer_not_found',
]);

/** HTTP status of a result code on the single-transfer endpoint (API.md table). */
export function statusForResult(code: ResultCode): number {
  if (code === 'created') return 201;
  if (code === 'exists') return 200;
  if (code === 'exists_with_different_fields') return 409;
  if (INVALID.has(code)) return 400;
  if (NOT_FOUND.has(code)) return 404;
  // Every other code (and the batch-only ones, as in ApiException.fromResult) is 422.
  return 422;
}

// ---------------------------------------------------------------- records

export interface AccountRec {
  id: string;
  ledger: number;
  code: number;
  name: string;
  flags: AccountFlags;
  dp: bigint;
  dP: bigint;
  cp: bigint;
  cP: bigint;
  createdAt: number;
}

export interface TransferRec {
  id: string;
  debitAccountId: string;
  creditAccountId: string;
  amount: bigint;
  ledger: number;
  code: number;
  flags: TransferFlags;
  pendingId: string | null;
  timeoutSeconds: number;
  reference: string | null;
  seq: number;
  timestamp: number;
  /** Lifecycle of a pending transfer (lives in a separate table in the backend). */
  pendingStatus: PendingStatus | null;
  expiresAt: number | null;
}

export interface HistoryRec {
  id: number;
  transferId: string;
  seq: number;
  timestamp: number;
  dp: bigint;
  dP: bigint;
  cp: bigint;
  cP: bigint;
}

/** A parsed transfer request. `ledger`/`code` 0 and null ids mean "omitted" (post/void). */
export interface TransferInput {
  id: string;
  debitAccountId: string | null;
  creditAccountId: string | null;
  amount: bigint;
  ledger: number;
  code: number;
  flags: TransferFlags;
  pendingId: string | null;
  timeoutSeconds: number;
  reference: string | null;
}

export interface AccountInput {
  id: string;
  ledger: number;
  code: number;
  name: string;
  flags: AccountFlags;
}

export interface ItemResult {
  index: number;
  id: string;
  code: ResultCode;
  transfer: TransferRec | null;
  detail: string | null;
}

export const NO_TRANSFER_FLAGS: TransferFlags = {
  linked: false,
  pending: false,
  postPendingTransfer: false,
  voidPendingTransfer: false,
};

export const NO_ACCOUNT_FLAGS: AccountFlags = {
  debitsMustNotExceedCredits: false,
  creditsMustNotExceedDebits: false,
  history: false,
  closed: false,
};

/** Convenience for building inputs in code (seed, simulation, tests). */
export type TransferInputInit = Partial<Omit<TransferInput, 'flags'>> & {
  id: string;
  flags?: Partial<TransferFlags>;
};

export function transferInput(p: TransferInputInit): TransferInput {
  return {
    id: p.id,
    debitAccountId: p.debitAccountId ?? null,
    creditAccountId: p.creditAccountId ?? null,
    amount: p.amount ?? 0n,
    ledger: p.ledger ?? 0,
    code: p.code ?? 0,
    flags: { ...NO_TRANSFER_FLAGS, ...p.flags },
    pendingId: p.pendingId ?? null,
    timeoutSeconds: p.timeoutSeconds ?? 0,
    reference: p.reference ?? null,
  };
}

// ---------------------------------------------------------------- wire views

const iso = (ms: number): string => new Date(ms).toISOString();

export function accountView(a: AccountRec): Account {
  return {
    id: a.id,
    ledger: a.ledger,
    code: a.code,
    name: a.name,
    flags: { ...a.flags },
    debitsPending: a.dp.toString(),
    debitsPosted: a.dP.toString(),
    creditsPending: a.cp.toString(),
    creditsPosted: a.cP.toString(),
    createdAt: iso(a.createdAt),
  };
}

export function transferView(t: TransferRec): Transfer {
  return {
    id: t.id,
    debitAccountId: t.debitAccountId,
    creditAccountId: t.creditAccountId,
    amount: t.amount.toString(),
    ledger: t.ledger,
    code: t.code,
    flags: { ...t.flags },
    pendingId: t.pendingId,
    timeoutSeconds: t.timeoutSeconds,
    reference: t.reference,
    seq: String(t.seq),
    timestamp: iso(t.timestamp),
    pendingStatus: t.pendingStatus,
    expiresAt: t.expiresAt === null ? null : iso(t.expiresAt),
  };
}

function historyView(h: HistoryRec): BalanceSnapshot {
  return {
    transferId: h.transferId,
    seq: String(h.seq),
    timestamp: iso(h.timestamp),
    debitsPending: h.dp.toString(),
    debitsPosted: h.dP.toString(),
    creditsPending: h.cp.toString(),
    creditsPosted: h.cP.toString(),
  };
}

// ---------------------------------------------------------------- cursors

function b64urlEncode(raw: string): string {
  return btoa(raw).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecode(cursor: string): string {
  if (!/^[A-Za-z0-9_-]*$/.test(cursor)) throw badCursor();
  const b64 = cursor.replace(/-/g, '+').replace(/_/g, '/');
  try {
    return atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  } catch {
    throw badCursor();
  }
}

function badCursor(): DemoApiError {
  return DemoApiError.invalid('cursor', 'is not a valid cursor');
}

/** Same format as the backend's Cursors: base64url("n:<long>"). */
export function encodeLongCursor(value: number): string {
  return b64urlEncode(`n:${value}`);
}

export function decodeLongCursor(cursor: string): number {
  const raw = b64urlDecode(cursor);
  const m = /^n:(-?\d{1,19})$/.exec(raw);
  if (!m?.[1]) throw badCursor();
  const v = Number(m[1]);
  if (!Number.isSafeInteger(v) || v < 1) throw badCursor();
  return v;
}

/** base64url("a:<createdAt micros>:<uuid>"). */
export function encodeAccountCursor(createdAt: number, id: string): string {
  return b64urlEncode(`a:${createdAt * 1000}:${id}`);
}

export function decodeAccountCursor(cursor: string): { createdAt: number; id: string } {
  const parts = b64urlDecode(cursor).split(':');
  if (parts.length !== 3 || parts[0] !== 'a') throw badCursor();
  const micros = Number(parts[1]);
  const id = (parts[2] ?? '').toLowerCase();
  if (!/^-?\d+$/.test(parts[1] ?? '') || !Number.isSafeInteger(micros) || !isUuid(id)) {
    throw badCursor();
  }
  return { createdAt: Math.floor(micros / 1000), id };
}

export function checkLimit(limit: number): number {
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw DemoApiError.invalid('limit', `must be between 1 and ${MAX_LIMIT}`);
  }
  return limit;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(v: string): boolean {
  return UUID_RE.test(v);
}

// ---------------------------------------------------------------- pure rules

type Outcome =
  | {
      ok: true;
      transfer: TransferRec;
      debit: AccountRec;
      credit: AccountRec;
      resolved: PendingStatus | null;
    }
  | { ok: false; code: ResultCode; detail: string | null };

const reject = (code: ResultCode, detail: string | null = null): Outcome => ({
  ok: false,
  code,
  detail,
});

function resolves(f: TransferFlags): boolean {
  return f.postPendingTransfer || f.voidPendingTransfer;
}

function exceeds(pending: bigint, posted: bigint, amount: bigint, limit: bigint): boolean {
  return pending + posted + amount > limit;
}

function overflows(
  pending: bigint,
  posted: bigint,
  amount: bigint,
  addsToPending: boolean,
): boolean {
  return (
    pending + posted + amount > MAX_I64 || (addsToPending ? pending : posted) + amount > MAX_I64
  );
}

function withCounters(a: AccountRec, dp: bigint, dP: bigint, cp: bigint, cP: bigint): AccountRec {
  return { ...a, dp, dP, cp, cP };
}

/**
 * Validates and applies one transfer (TransferEngine.apply). Rejections are values.
 * `debit`/`credit` are the snapshots (for post/void: the pending transfer's accounts).
 */
export function applyTransfer(
  req: TransferInput,
  debit: AccountRec | null,
  credit: AccountRec | null,
  pending: TransferRec | null,
  now: number,
): Outcome {
  if (req.id === NIL_UUID) return reject('id_must_not_be_nil');
  const f = req.flags;
  const phases = Number(f.pending) + Number(f.postPendingTransfer) + Number(f.voidPendingTransfer);
  if (phases > 1) return reject('flags_are_mutually_exclusive');
  if (resolves(f)) {
    if (req.pendingId === null || req.pendingId === NIL_UUID) return reject('pending_id_required');
  } else if (req.pendingId !== null) {
    return reject('pending_id_must_be_null');
  }
  if (req.timeoutSeconds !== 0 && !f.pending) return reject('timeout_reserved_for_pending');
  return resolves(f) ? resolve(req, debit, credit, pending, now) : create(req, debit, credit, now);
}

function create(
  req: TransferInput,
  debit: AccountRec | null,
  credit: AccountRec | null,
  now: number,
): Outcome {
  if (!debit) return reject('debit_account_not_found');
  if (!credit) return reject('credit_account_not_found');
  if (debit.id === credit.id) return reject('accounts_must_be_different');
  if (debit.ledger !== credit.ledger) return reject('ledger_must_match');
  if (req.ledger !== debit.ledger) return reject('transfer_must_have_same_ledger_as_accounts');
  const amount = req.amount;
  if (amount === 0n) return reject('amount_must_be_positive');
  if (debit.flags.closed) return reject('debit_account_closed');
  if (credit.flags.closed) return reject('credit_account_closed');
  if (debit.flags.debitsMustNotExceedCredits && exceeds(debit.dp, debit.dP, amount, debit.cP)) {
    return reject('exceeds_credits');
  }
  if (credit.flags.creditsMustNotExceedDebits && exceeds(credit.cp, credit.cP, amount, credit.dP)) {
    return reject('exceeds_debits');
  }
  const pendingPhase = req.flags.pending;
  if (
    overflows(debit.dp, debit.dP, amount, pendingPhase) ||
    overflows(credit.cp, credit.cP, amount, pendingPhase)
  ) {
    return reject('overflows_balance');
  }
  const base = {
    id: req.id,
    debitAccountId: debit.id,
    creditAccountId: credit.id,
    amount,
    ledger: req.ledger,
    code: req.code,
    flags: { ...req.flags },
    pendingId: null,
    reference: req.reference,
    seq: 0,
    timestamp: now,
  };
  if (pendingPhase) {
    return {
      ok: true,
      transfer: {
        ...base,
        timeoutSeconds: req.timeoutSeconds,
        pendingStatus: 'PENDING',
        expiresAt: req.timeoutSeconds > 0 ? now + req.timeoutSeconds * 1000 : null,
      },
      debit: withCounters(debit, debit.dp + amount, debit.dP, debit.cp, debit.cP),
      credit: withCounters(credit, credit.dp, credit.dP, credit.cp + amount, credit.cP),
      resolved: null,
    };
  }
  return {
    ok: true,
    transfer: { ...base, timeoutSeconds: 0, pendingStatus: null, expiresAt: null },
    debit: withCounters(debit, debit.dp, debit.dP + amount, debit.cp, debit.cP),
    credit: withCounters(credit, credit.dp, credit.dP, credit.cp, credit.cP + amount),
    resolved: null,
  };
}

function resolve(
  req: TransferInput,
  debit: AccountRec | null,
  credit: AccountRec | null,
  pending: TransferRec | null,
  now: number,
): Outcome {
  if (!pending) return reject('pending_transfer_not_found');
  if (!pending.flags.pending || pending.pendingStatus === null) {
    return reject('pending_transfer_not_pending');
  }
  if (req.debitAccountId !== null && req.debitAccountId !== pending.debitAccountId) {
    return reject('pending_transfer_has_different_debit_account_id');
  }
  if (req.creditAccountId !== null && req.creditAccountId !== pending.creditAccountId) {
    return reject('pending_transfer_has_different_credit_account_id');
  }
  if (req.ledger !== 0 && req.ledger !== pending.ledger) {
    return reject('pending_transfer_has_different_ledger');
  }
  if (req.code !== 0 && req.code !== pending.code)
    return reject('pending_transfer_has_different_code');
  if (pending.pendingStatus === 'POSTED') return reject('pending_transfer_already_posted');
  if (pending.pendingStatus === 'VOIDED') return reject('pending_transfer_already_voided');
  if (pending.pendingStatus === 'EXPIRED') return reject('pending_transfer_expired');
  if (pending.expiresAt !== null && now >= pending.expiresAt)
    return reject('pending_transfer_expired');
  const pendingAmount = pending.amount;
  const amount = req.amount === 0n ? pendingAmount : req.amount;
  if (amount > pendingAmount) return reject('exceeds_pending_transfer_amount');
  const post = req.flags.postPendingTransfer;
  if (!post && amount < pendingAmount) return reject('pending_transfer_has_different_amount');
  if (!debit) return reject('debit_account_not_found');
  if (!credit) return reject('credit_account_not_found');
  let dP = debit.dP;
  let cP = credit.cP;
  if (post) {
    dP += amount;
    cP += amount;
    if (dP > MAX_I64 || cP > MAX_I64) return reject('overflows_balance');
  }
  return {
    ok: true,
    transfer: {
      id: req.id,
      debitAccountId: pending.debitAccountId,
      creditAccountId: pending.creditAccountId,
      amount,
      ledger: pending.ledger,
      code: pending.code,
      flags: { ...req.flags },
      pendingId: pending.id,
      timeoutSeconds: 0,
      reference: req.reference,
      seq: 0,
      timestamp: now,
      pendingStatus: null,
      expiresAt: null,
    },
    debit: withCounters(debit, debit.dp - pendingAmount, dP, debit.cp, debit.cP),
    credit: withCounters(credit, credit.dp, credit.dP, credit.cp - pendingAmount, cP),
    resolved: post ? 'POSTED' : 'VOIDED',
  };
}

/** Fills what a post/void may omit from the pending transfer, for idempotency comparison. */
function normalize(req: TransferInput, pending: TransferRec | null): TransferInput {
  if (!resolves(req.flags) || !pending) return req;
  return {
    ...req,
    debitAccountId: req.debitAccountId ?? pending.debitAccountId,
    creditAccountId: req.creditAccountId ?? pending.creditAccountId,
    amount: req.amount !== 0n ? req.amount : pending.amount,
    ledger: req.ledger !== 0 ? req.ledger : pending.ledger,
    code: req.code !== 0 ? req.code : pending.code,
  };
}

function sameFlags(a: TransferFlags, b: TransferFlags): boolean {
  return (
    a.linked === b.linked &&
    a.pending === b.pending &&
    a.postPendingTransfer === b.postPendingTransfer &&
    a.voidPendingTransfer === b.voidPendingTransfer
  );
}

/** Client-supplied fields (JSON names) that differ between a stored and an incoming transfer. */
export function differingFields(stored: TransferRec, incoming: TransferInput): string[] {
  const diff: string[] = [];
  if (stored.debitAccountId !== incoming.debitAccountId) diff.push('debitAccountId');
  if (stored.creditAccountId !== incoming.creditAccountId) diff.push('creditAccountId');
  if (stored.amount !== incoming.amount) diff.push('amount');
  if (stored.ledger !== incoming.ledger) diff.push('ledger');
  if (stored.code !== incoming.code) diff.push('code');
  if (!sameFlags(stored.flags, incoming.flags)) diff.push('flags');
  if (stored.pendingId !== incoming.pendingId) diff.push('pendingId');
  if (stored.timeoutSeconds !== incoming.timeoutSeconds) diff.push('timeoutSeconds');
  if (stored.reference !== incoming.reference) diff.push('reference');
  return diff;
}

// ---------------------------------------------------------------- engine

export interface EngineOptions {
  ledgers: Ledger[];
  /** Id generator for activity event ids (seeded in the seed, crypto.randomUUID live). */
  uuid?: () => string;
}

export type ActivityListener = (item: ActivityItem) => void;

/** Serialised engine state (compact tuples; BigInts as strings). */
export interface EngineSnapshot {
  ledgers: Ledger[];
  nextSeq: number;
  nextHistoryId: number;
  accounts: [string, number, number, string, number, string, string, string, string, number][];
  transfers: [
    string,
    string,
    string,
    string,
    number,
    number,
    number,
    string | null,
    number,
    string | null,
    number,
    number,
    PendingStatus | null,
    number | null,
  ][];
  history: [string, [number, string, number, number, string, string, string, string][]][];
  activity: ActivityItem[];
}

interface ChainCtx {
  working: Map<string, AccountRec>;
  staged: Map<string, TransferRec>;
  stagedOrder: TransferRec[];
  /** pendingId -> new status, applied on commit. */
  resolutions: Map<string, PendingStatus>;
  history: { accountId: string; rec: Omit<HistoryRec, 'id'> }[];
  events: { type: ActivityType; transfer: TransferRec }[];
}

export class LedgerEngine {
  readonly ledgers: Ledger[];
  private readonly accounts = new Map<string, AccountRec>();
  /** Sorted ascending by (createdAt, id). */
  private accountOrder: AccountRec[] = [];
  private readonly transfers = new Map<string, TransferRec>();
  /** Ascending by seq. */
  private transferLog: TransferRec[] = [];
  private readonly byAccount = new Map<string, TransferRec[]>();
  private readonly history = new Map<string, HistoryRec[]>();
  /** Open pending transfers with an expiry, for the expiry job. */
  private readonly openExpiring = new Map<string, TransferRec>();
  private activityLog: ActivityItem[] = [];
  private nextSeq = 1;
  private nextHistoryId = 1;
  private readonly listeners = new Set<ActivityListener>();
  private uuid: () => string;

  constructor(opts: EngineOptions) {
    this.ledgers = [...opts.ledgers].sort((a, b) => a.id - b.id);
    this.uuid = opts.uuid ?? (() => crypto.randomUUID());
  }

  setUuid(uuid: () => string): void {
    this.uuid = uuid;
  }

  onActivity(listener: ActivityListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // ------------------------------------------------------------ accounts

  /** Idempotent create (AccountService.create). Throws DemoApiError on 409/422. */
  createAccount(input: AccountInput, now: number): { created: boolean; account: AccountRec } {
    const id = input.id.toLowerCase();
    const existing = this.accounts.get(id);
    if (existing) return { created: false, account: compareAccount(existing, input) };
    if (!this.ledgers.some((l) => l.id === input.ledger)) {
      throw new DemoApiError(422, 'ledger_not_found', `Ledger ${input.ledger} does not exist`);
    }
    const account: AccountRec = {
      id,
      ledger: input.ledger,
      code: input.code,
      name: input.name,
      flags: { ...input.flags, closed: false },
      dp: 0n,
      dP: 0n,
      cp: 0n,
      cP: 0n,
      createdAt: now,
    };
    this.insertAccount(account);
    this.emit({
      eventId: this.uuid(),
      type: 'account.created',
      // The backend sends null here (ActivityEntry.seq is null for accounts); API.md types it as a string.
      seq: null as unknown as string,
      transferId: null,
      accountId: id,
      amount: null,
      ledger: account.ledger,
      occurredAt: iso(now),
      summary: `Account created: ${account.name.slice(0, 100)}`,
    });
    return { created: true, account };
  }

  private insertAccount(account: AccountRec): void {
    this.accounts.set(account.id, account);
    const order = this.accountOrder;
    // Usually appended (time moves forward); otherwise insert in place.
    const last = order[order.length - 1];
    if (!last || compareAccountKey(last, account) < 0) order.push(account);
    else {
      let i = order.length;
      while (i > 0 && compareAccountKey(order[i - 1]!, account) > 0) i--;
      order.splice(i, 0, account);
    }
  }

  /** Closes an account (no API for this in v1; used by the seed to show `closed`). */
  closeAccount(id: string): void {
    const a = this.accounts.get(id);
    if (a) this.replaceAccount({ ...a, flags: { ...a.flags, closed: true } });
  }

  private replaceAccount(a: AccountRec): void {
    this.accounts.set(a.id, a);
    const i = this.accountOrder.findIndex((x) => x.id === a.id);
    if (i >= 0) this.accountOrder[i] = a;
  }

  getAccount(id: string): AccountRec {
    const a = this.accounts.get(id.toLowerCase());
    if (!a) throw new DemoApiError(404, 'account_not_found', `Account ${id} does not exist`);
    return a;
  }

  findAccount(id: string): AccountRec | undefined {
    return this.accounts.get(id.toLowerCase());
  }

  allAccounts(): readonly AccountRec[] {
    return this.accountOrder;
  }

  listAccounts(limit: number, cursor: string | null): Page<Account> {
    checkLimit(limit);
    const order = this.accountOrder;
    let end = order.length; // exclusive, walking backwards
    if (cursor !== null) {
      const key = decodeAccountCursor(cursor);
      // First index whose key is >= cursor; everything before it is strictly older.
      let lo = 0;
      let hi = order.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (compareAccountKey(order[mid]!, key) < 0) lo = mid + 1;
        else hi = mid;
      }
      end = lo;
    }
    const items: AccountRec[] = [];
    for (let i = end - 1; i >= 0 && items.length < limit; i--) items.push(order[i]!);
    const more = end - items.length > 0;
    const lastItem = items[items.length - 1];
    return {
      items: items.map(accountView),
      nextCursor: more && lastItem ? encodeAccountCursor(lastItem.createdAt, lastItem.id) : null,
    };
  }

  accountTransfers(id: string, limit: number, cursor: string | null): Page<Transfer> {
    checkLimit(limit);
    const account = this.getAccount(id);
    const before = cursor === null ? Number.MAX_SAFE_INTEGER : decodeLongCursor(cursor);
    return pageBySeq(
      this.byAccount.get(account.id) ?? [],
      before,
      limit,
      (t) => t.seq,
      transferView,
    );
  }

  accountBalances(id: string, limit: number, cursor: string | null): Page<BalanceSnapshot> {
    checkLimit(limit);
    const account = this.getAccount(id);
    if (!account.flags.history) {
      throw new DemoApiError(
        422,
        'history_not_enabled',
        `Account ${account.id} was created without the history flag`,
      );
    }
    const before = cursor === null ? Number.MAX_SAFE_INTEGER : decodeLongCursor(cursor);
    return pageBySeq(this.history.get(account.id) ?? [], before, limit, (h) => h.id, historyView);
  }

  // ------------------------------------------------------------ transfers

  getTransfer(id: string): TransferRec {
    const t = this.transfers.get(id.toLowerCase());
    if (!t) throw new DemoApiError(404, 'transfer_not_found', `Transfer ${id} does not exist`);
    return t;
  }

  findTransfer(id: string): TransferRec | undefined {
    return this.transfers.get(id.toLowerCase());
  }

  allTransfers(): readonly TransferRec[] {
    return this.transferLog;
  }

  listTransfers(
    status: PendingStatus | null,
    limit: number,
    cursor: string | null,
  ): Page<Transfer> {
    checkLimit(limit);
    const before = cursor === null ? Number.MAX_SAFE_INTEGER : decodeLongCursor(cursor);
    const log = this.transferLog;
    const items: TransferRec[] = [];
    let i = upperIndex(log, before, (t) => t.seq) - 1;
    let more = false;
    for (; i >= 0; i--) {
      const t = log[i]!;
      if (status !== null && t.pendingStatus !== status) continue;
      if (items.length === limit) {
        more = true;
        break;
      }
      items.push(t);
    }
    const lastItem = items[items.length - 1];
    return {
      items: items.map(transferView),
      nextCursor: more && lastItem ? encodeLongCursor(lastItem.seq) : null,
    };
  }

  /** POST /transfers (TransferService.submit). */
  submit(req: TransferInput, now: number): ItemResult {
    if (req.flags.linked) {
      return {
        index: 0,
        id: req.id,
        code: 'linked_not_allowed',
        transfer: null,
        detail: 'linked is only allowed in POST /transfers/batch',
      };
    }
    const stored = this.transfers.get(req.id);
    if (stored) return this.compareWithStored(req, stored, 0, null);
    return this.runChain([req], 0, now)[0]!;
  }

  /** POST /transfers/batch (TransferService.submitBatch). */
  submitBatch(reqs: TransferInput[], now: number): ItemResult[] {
    const results: ItemResult[] = [];
    const n = reqs.length;
    let i = 0;
    while (i < n) {
      let end = i;
      while (end < n && reqs[end]!.flags.linked) end++;
      if (end >= n) {
        for (let k = i; k < n; k++) {
          results.push({
            index: k,
            id: reqs[k]!.id,
            code: k === n - 1 ? 'linked_event_chain_open' : 'linked_event_failed',
            transfer: null,
            detail: null,
          });
        }
        break;
      }
      results.push(...this.runChain(reqs.slice(i, end + 1), i, now));
      i = end + 1;
    }
    return results;
  }

  private lookupTransfer(id: string, ctx: ChainCtx | null): TransferRec | undefined {
    const staged = ctx?.staged.get(id);
    const t = staged ?? this.transfers.get(id);
    if (!t || !ctx) return t;
    const status = ctx.resolutions.get(id);
    return status ? { ...t, pendingStatus: status } : t;
  }

  private compareWithStored(
    req: TransferInput,
    stored: TransferRec,
    index: number,
    ctx: ChainCtx | null,
  ): ItemResult {
    const pending =
      req.pendingId === null ? null : (this.lookupTransfer(req.pendingId, ctx) ?? null);
    const diff = differingFields(stored, normalize(req, pending));
    if (diff.length === 0) {
      // Return the stored transfer with its current pending status.
      return { index, id: req.id, code: 'exists', transfer: stored, detail: null };
    }
    return {
      index,
      id: req.id,
      code: 'exists_with_different_fields',
      transfer: null,
      detail: `A transfer with this id exists with different fields: ${diff.join(', ')}`,
    };
  }

  private runChain(chain: TransferInput[], offset: number, now: number): ItemResult[] {
    const ctx: ChainCtx = {
      working: new Map(),
      staged: new Map(),
      stagedOrder: [],
      resolutions: new Map(),
      history: [],
      events: [],
    };
    if (chain.length > 1) {
      const replay = this.tryFullReplay(chain, offset);
      if (replay) return replay;
    }
    const done: ItemResult[] = [];
    for (let k = 0; k < chain.length; k++) {
      const item = this.executeOne(chain[k]!, offset + k, now, ctx);
      done.push(item);
      const ok =
        chain.length === 1
          ? item.code === 'created' || item.code === 'exists'
          : item.code === 'created';
      if (!ok) {
        // Rollback: nothing staged is committed (sequence numbers stay consumed, like bigserial).
        return chain.map((t, j) =>
          j === k
            ? item
            : {
                index: offset + j,
                id: t.id,
                code: 'linked_event_failed',
                transfer: null,
                detail: null,
              },
        );
      }
    }
    this.commit(ctx);
    return done.map((r) => {
      const committed = r.transfer ? this.transfers.get(r.transfer.id) : undefined;
      return committed ? { ...r, transfer: committed } : r;
    });
  }

  private tryFullReplay(chain: TransferInput[], offset: number): ItemResult[] | null {
    const results: ItemResult[] = [];
    for (let k = 0; k < chain.length; k++) {
      const req = chain[k]!;
      const stored = this.transfers.get(req.id);
      if (!stored) return null;
      const r = this.compareWithStored(req, stored, offset + k, null);
      if (r.code !== 'exists') return null;
      results.push(r);
    }
    return results;
  }

  private workingAccount(id: string | null, ctx: ChainCtx): AccountRec | null {
    if (id === null) return null;
    return ctx.working.get(id) ?? this.accounts.get(id) ?? null;
  }

  private executeOne(req: TransferInput, index: number, now: number, ctx: ChainCtx): ItemResult {
    const existing = ctx.staged.get(req.id) ?? this.transfers.get(req.id);
    if (existing) return this.compareWithStored(req, existing, index, ctx);
    const pending =
      req.pendingId === null ? null : (this.lookupTransfer(req.pendingId, ctx) ?? null);
    let debitId = req.debitAccountId;
    let creditId = req.creditAccountId;
    if (resolves(req.flags) && pending) {
      debitId = pending.debitAccountId;
      creditId = pending.creditAccountId;
    }
    const outcome = applyTransfer(
      req,
      this.workingAccount(debitId, ctx),
      this.workingAccount(creditId, ctx),
      pending,
      now,
    );
    if (!outcome.ok) {
      return { index, id: req.id, code: outcome.code, transfer: null, detail: outcome.detail };
    }
    const stored: TransferRec = { ...outcome.transfer, seq: this.nextSeq++ };
    ctx.staged.set(stored.id, stored);
    ctx.stagedOrder.push(stored);
    if (outcome.resolved && pending) ctx.resolutions.set(pending.id, outcome.resolved);
    ctx.working.set(outcome.debit.id, outcome.debit);
    ctx.working.set(outcome.credit.id, outcome.credit);
    for (const a of [outcome.debit, outcome.credit]) {
      if (a.flags.history) ctx.history.push({ accountId: a.id, rec: snapshotOf(a, stored, now) });
    }
    const type: ActivityType = stored.flags.postPendingTransfer
      ? 'transfer.posted'
      : stored.flags.voidPendingTransfer
        ? 'transfer.voided'
        : 'transfer.created';
    ctx.events.push({ type, transfer: stored });
    return { index, id: req.id, code: 'created', transfer: stored, detail: null };
  }

  private commit(ctx: ChainCtx): void {
    for (const a of ctx.working.values()) this.replaceAccountCounters(a);
    for (const t of ctx.stagedOrder) {
      this.transfers.set(t.id, t);
      this.transferLog.push(t);
      for (const accountId of new Set([t.debitAccountId, t.creditAccountId])) {
        let list = this.byAccount.get(accountId);
        if (!list) this.byAccount.set(accountId, (list = []));
        list.push(t);
      }
      if (t.pendingStatus === 'PENDING' && t.expiresAt !== null) this.openExpiring.set(t.id, t);
    }
    for (const [pendingId, status] of ctx.resolutions) {
      const p = this.transfers.get(pendingId);
      if (p) {
        p.pendingStatus = status;
        this.openExpiring.delete(pendingId);
      }
    }
    for (const h of ctx.history) this.pushHistory(h.accountId, h.rec);
    for (const e of ctx.events) this.emitTransfer(e.type, e.transfer);
  }

  private replaceAccountCounters(a: AccountRec): void {
    const current = this.accounts.get(a.id);
    if (!current) return;
    current.dp = a.dp;
    current.dP = a.dP;
    current.cp = a.cp;
    current.cP = a.cP;
  }

  private pushHistory(accountId: string, rec: Omit<HistoryRec, 'id'>): void {
    let list = this.history.get(accountId);
    if (!list) this.history.set(accountId, (list = []));
    list.push({ id: this.nextHistoryId++, ...rec });
  }

  // ------------------------------------------------------------ expiry

  /** Ids of open pending transfers whose expiresAt has passed, oldest expiry first. */
  dueForExpiry(now: number): TransferRec[] {
    const due: TransferRec[] = [];
    for (const t of this.openExpiring.values()) {
      if (t.expiresAt !== null && now >= t.expiresAt) due.push(t);
    }
    return due.sort((a, b) => a.expiresAt! - b.expiresAt! || a.seq - b.seq);
  }

  /** The expiry job: releases every due pending transfer. Returns how many expired. */
  expireDue(now: number): number {
    let n = 0;
    for (const t of this.dueForExpiry(now)) if (this.expire(t, now)) n++;
    return n;
  }

  private expire(pending: TransferRec, now: number): boolean {
    if (
      pending.pendingStatus !== 'PENDING' ||
      pending.expiresAt === null ||
      now < pending.expiresAt
    ) {
      return false;
    }
    const debit = this.accounts.get(pending.debitAccountId);
    const credit = this.accounts.get(pending.creditAccountId);
    if (!debit || !credit) return false;
    debit.dp -= pending.amount;
    credit.cp -= pending.amount;
    pending.pendingStatus = 'EXPIRED';
    this.openExpiring.delete(pending.id);
    for (const a of debit === credit ? [debit] : [debit, credit]) {
      if (a.flags.history) this.pushHistory(a.id, snapshotOf(a, pending, now));
    }
    this.emitTransfer('transfer.expired', pending, now);
    return true;
  }

  // ------------------------------------------------------------ activity

  private emitTransfer(type: ActivityType, t: TransferRec, at: number = t.timestamp): void {
    const what =
      type === 'transfer.posted'
        ? 'Pending transfer posted'
        : type === 'transfer.voided'
          ? 'Pending transfer voided'
          : type === 'transfer.expired'
            ? 'Pending transfer expired'
            : t.flags.pending
              ? 'Pending transfer created'
              : 'Transfer created';
    this.emit({
      eventId: this.uuid(),
      type,
      seq: String(t.seq),
      transferId: t.id,
      accountId: null,
      amount: t.amount.toString(),
      ledger: t.ledger,
      occurredAt: iso(at),
      summary: `${what}: ${t.amount} (ledger ${t.ledger})`,
    });
  }

  private emit(item: ActivityItem): void {
    this.activityLog.push(item);
    if (this.activityLog.length > ACTIVITY_KEEP * 1.5) {
      this.activityLog = this.activityLog.slice(-ACTIVITY_KEEP);
    }
    for (const l of this.listeners) l(item);
  }

  /** GET /activity: newest first. */
  activity(limit: number): ActivityItem[] {
    checkLimit(limit);
    const out: ActivityItem[] = [];
    const log = this.activityLog;
    const floor = Math.max(0, log.length - ACTIVITY_KEEP);
    for (let i = log.length - 1; i >= floor && out.length < limit; i--) out.push(log[i]!);
    return out;
  }

  /** Activity after the given event id (oldest first), for Last-Event-ID replay. */
  activitySince(eventId: string): ActivityItem[] | null {
    const i = this.activityLog.findIndex((a) => a.eventId === eventId);
    return i < 0 ? null : this.activityLog.slice(i + 1);
  }

  // ------------------------------------------------------------ reconciliation

  reconciliation(now: number): Reconciliation {
    const recomputed = new Map<string, { dp: bigint; dP: bigint; cp: bigint; cP: bigint }>();
    const get = (id: string) => {
      let r = recomputed.get(id);
      if (!r) recomputed.set(id, (r = { dp: 0n, dP: 0n, cp: 0n, cP: 0n }));
      return r;
    };
    for (const t of this.transferLog) {
      const d = get(t.debitAccountId);
      const c = get(t.creditAccountId);
      if (t.flags.pending) {
        if (t.pendingStatus === 'PENDING') {
          d.dp += t.amount;
          c.cp += t.amount;
        }
      } else if (!t.flags.voidPendingTransfer) {
        d.dP += t.amount;
        c.cP += t.amount;
      }
    }
    const mismatches: AccountMismatch[] = [];
    const totals = new Map<number, { dp: bigint; dP: bigint; cp: bigint; cP: bigint }>();
    for (const l of this.ledgers) totals.set(l.id, { dp: 0n, dP: 0n, cp: 0n, cP: 0n });
    for (const a of this.accountOrder) {
      const r = recomputed.get(a.id) ?? { dp: 0n, dP: 0n, cp: 0n, cP: 0n };
      const check = (field: AccountMismatch['field'], stored: bigint, re: bigint) => {
        if (stored !== re) {
          mismatches.push({
            accountId: a.id,
            field,
            stored: stored.toString(),
            recomputed: re.toString(),
          });
        }
      };
      check('debitsPending', a.dp, r.dp);
      check('debitsPosted', a.dP, r.dP);
      check('creditsPending', a.cp, r.cp);
      check('creditsPosted', a.cP, r.cP);
      const t = totals.get(a.ledger);
      if (t) {
        t.dp += a.dp;
        t.dP += a.dP;
        t.cp += a.cp;
        t.cP += a.cP;
      }
    }
    let balanced = mismatches.length === 0;
    const ledgers: LedgerReconciliation[] = [];
    for (const [ledger, t] of totals) {
      const ok = t.dP === t.cP && t.dp === t.cp;
      balanced &&= ok;
      ledgers.push({
        ledger,
        debitsPosted: t.dP.toString(),
        creditsPosted: t.cP.toString(),
        debitsPending: t.dp.toString(),
        creditsPending: t.cp.toString(),
        balanced: ok,
      });
    }
    return { checkedAt: iso(now), balanced, ledgers, accountMismatches: mismatches };
  }

  // ------------------------------------------------------------ persistence

  snapshot(): EngineSnapshot {
    return {
      ledgers: this.ledgers,
      nextSeq: this.nextSeq,
      nextHistoryId: this.nextHistoryId,
      accounts: this.accountOrder.map((a) => [
        a.id,
        a.ledger,
        a.code,
        a.name,
        flagBits(a.flags),
        a.dp.toString(),
        a.dP.toString(),
        a.cp.toString(),
        a.cP.toString(),
        a.createdAt,
      ]),
      transfers: this.transferLog.map((t) => [
        t.id,
        t.debitAccountId,
        t.creditAccountId,
        t.amount.toString(),
        t.ledger,
        t.code,
        transferFlagBits(t.flags),
        t.pendingId,
        t.timeoutSeconds,
        t.reference,
        t.seq,
        t.timestamp,
        t.pendingStatus,
        t.expiresAt,
      ]),
      history: [...this.history].map(([id, list]) => [
        id,
        list.map((h) => [
          h.id,
          h.transferId,
          h.seq,
          h.timestamp,
          h.dp.toString(),
          h.dP.toString(),
          h.cp.toString(),
          h.cP.toString(),
        ]),
      ]),
      activity: this.activityLog.slice(-ACTIVITY_KEEP),
    };
  }

  static restore(s: EngineSnapshot, opts: Omit<EngineOptions, 'ledgers'> = {}): LedgerEngine {
    const e = new LedgerEngine({ ...opts, ledgers: s.ledgers });
    e.nextSeq = s.nextSeq;
    e.nextHistoryId = s.nextHistoryId;
    for (const [id, ledger, code, name, bits, dp, dP, cp, cP, createdAt] of s.accounts) {
      const a: AccountRec = {
        id,
        ledger,
        code,
        name,
        flags: flagsFromBits(bits),
        dp: BigInt(dp),
        dP: BigInt(dP),
        cp: BigInt(cp),
        cP: BigInt(cP),
        createdAt,
      };
      e.accounts.set(id, a);
      e.accountOrder.push(a);
    }
    e.accountOrder.sort(compareAccountKey);
    for (const row of s.transfers) {
      const [id, debit, credit, amount, ledger, code, bits, pendingId, timeout, reference] = row;
      const [, , , , , , , , , , seq, timestamp, pendingStatus, expiresAt] = row;
      const t: TransferRec = {
        id,
        debitAccountId: debit,
        creditAccountId: credit,
        amount: BigInt(amount),
        ledger,
        code,
        flags: transferFlagsFromBits(bits),
        pendingId,
        timeoutSeconds: timeout,
        reference,
        seq,
        timestamp,
        pendingStatus,
        expiresAt,
      };
      e.transfers.set(id, t);
      e.transferLog.push(t);
      for (const accountId of new Set([debit, credit])) {
        let list = e.byAccount.get(accountId);
        if (!list) e.byAccount.set(accountId, (list = []));
        list.push(t);
      }
      if (pendingStatus === 'PENDING' && expiresAt !== null) e.openExpiring.set(id, t);
    }
    for (const [accountId, rows] of s.history) {
      e.history.set(
        accountId,
        rows.map(([id, transferId, seq, timestamp, dp, dP, cp, cP]) => ({
          id,
          transferId,
          seq,
          timestamp,
          dp: BigInt(dp),
          dP: BigInt(dP),
          cp: BigInt(cp),
          cP: BigInt(cP),
        })),
      );
    }
    e.activityLog = [...s.activity];
    return e;
  }
}

// ---------------------------------------------------------------- helpers

function compareAccount(stored: AccountRec, req: AccountInput): AccountRec {
  const diff: string[] = [];
  if (stored.ledger !== req.ledger) diff.push('ledger');
  if (stored.code !== req.code) diff.push('code');
  if (stored.name !== req.name) diff.push('name');
  const f = stored.flags;
  const g = req.flags;
  if (
    f.debitsMustNotExceedCredits !== g.debitsMustNotExceedCredits ||
    f.creditsMustNotExceedDebits !== g.creditsMustNotExceedDebits ||
    f.history !== g.history ||
    f.closed !== g.closed
  ) {
    diff.push('flags');
  }
  if (diff.length > 0) {
    throw new DemoApiError(
      409,
      'exists_with_different_fields',
      `An account with this id exists with different ${diff.join(', ')}`,
    );
  }
  return stored;
}

function compareAccountKey(
  a: { createdAt: number; id: string },
  b: { createdAt: number; id: string },
): number {
  if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function snapshotOf(a: AccountRec, t: TransferRec, now: number): Omit<HistoryRec, 'id'> {
  return { transferId: t.id, seq: t.seq, timestamp: now, dp: a.dp, dP: a.dP, cp: a.cp, cP: a.cP };
}

/** First index whose key is >= `before` in an ascending list. */
function upperIndex<T>(list: readonly T[], before: number, key: (t: T) => number): number {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (key(list[mid]!) < before) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Newest-first page of an ascending list, keyset by `key < before`. */
function pageBySeq<T, V>(
  list: readonly T[],
  before: number,
  limit: number,
  key: (t: T) => number,
  view: (t: T) => V,
): Page<V> {
  const end = upperIndex(list, before, key);
  const start = Math.max(0, end - limit);
  const items: T[] = [];
  for (let i = end - 1; i >= start; i--) items.push(list[i]!);
  const lastItem = items[items.length - 1];
  return {
    items: items.map(view),
    nextCursor: start > 0 && lastItem ? encodeLongCursor(key(lastItem)) : null,
  };
}

function flagBits(f: AccountFlags): number {
  return (
    (f.debitsMustNotExceedCredits ? 1 : 0) |
    (f.creditsMustNotExceedDebits ? 2 : 0) |
    (f.history ? 4 : 0) |
    (f.closed ? 8 : 0)
  );
}

function flagsFromBits(b: number): AccountFlags {
  return {
    debitsMustNotExceedCredits: (b & 1) !== 0,
    creditsMustNotExceedDebits: (b & 2) !== 0,
    history: (b & 4) !== 0,
    closed: (b & 8) !== 0,
  };
}

function transferFlagBits(f: TransferFlags): number {
  return (
    (f.linked ? 1 : 0) |
    (f.pending ? 2 : 0) |
    (f.postPendingTransfer ? 4 : 0) |
    (f.voidPendingTransfer ? 8 : 0)
  );
}

function transferFlagsFromBits(b: number): TransferFlags {
  return {
    linked: (b & 1) !== 0,
    pending: (b & 2) !== 0,
    postPendingTransfer: (b & 4) !== 0,
    voidPendingTransfer: (b & 8) !== 0,
  };
}
