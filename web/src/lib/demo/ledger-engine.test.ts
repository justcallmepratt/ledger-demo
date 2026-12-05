import { describe, expect, it } from 'vitest';
import {
  DemoApiError,
  LedgerEngine,
  MAX_I64,
  NIL_UUID,
  NO_ACCOUNT_FLAGS,
  decodeLongCursor,
  encodeLongCursor,
  statusForResult,
  transferInput,
  type AccountRec,
  type ResultCode,
  type TransferInputInit,
} from './ledger-engine';
import { mulberry32, uuidFrom } from './seed';

const T0 = Date.parse('2026-11-26T08:00:00Z');
const rng = mulberry32(42);
const uid = () => uuidFrom(rng);

function setup() {
  const engine = new LedgerEngine({
    ledgers: [
      { id: 840, currency: 'USD', assetScale: 2 },
      { id: 978, currency: 'EUR', assetScale: 2 },
    ],
    uuid: uid,
  });
  let clock = T0;
  const tick = () => (clock += 1000);
  const account = (ledger = 840, flags: Partial<AccountRec['flags']> = {}) =>
    engine.createAccount(
      {
        id: uid(),
        ledger,
        code: 1,
        name: `acct ${clock}`,
        flags: { ...NO_ACCOUNT_FLAGS, ...flags },
      },
      tick(),
    ).account;
  const tx = (p: Omit<TransferInputInit, 'id'> & { id?: string }) =>
    engine.submit(
      transferInput({
        // Post/void inherit ledger and code from the pending transfer.
        ...(p.flags?.postPendingTransfer || p.flags?.voidPendingTransfer
          ? {}
          : { ledger: 840, code: 1 }),
        ...p,
        id: p.id ?? uid(),
      }),
      tick(),
    );
  return { engine, account, tx, tick, now: () => clock };
}

function sums(engine: LedgerEngine, ledger: number) {
  let dp = 0n;
  let dP = 0n;
  let cp = 0n;
  let cP = 0n;
  for (const a of engine.allAccounts()) {
    if (a.ledger !== ledger) continue;
    dp += a.dp;
    dP += a.dP;
    cp += a.cp;
    cP += a.cP;
  }
  return { dp, dP, cp, cP };
}

describe('single transfers', () => {
  it('creates, then replays idempotently, then conflicts on different fields', () => {
    const { engine, account, tx } = setup();
    const a = account();
    const b = account();
    const id = uid();
    const first = tx({
      id,
      debitAccountId: a.id,
      creditAccountId: b.id,
      amount: 1050n,
      reference: 'INV-1',
    });
    expect(first.code).toBe('created');
    expect(first.transfer?.seq).toBe(1);
    expect(engine.findAccount(a.id)?.dP).toBe(1050n);
    expect(engine.findAccount(b.id)?.cP).toBe(1050n);

    const again = tx({
      id,
      debitAccountId: a.id,
      creditAccountId: b.id,
      amount: 1050n,
      reference: 'INV-1',
    });
    expect(again.code).toBe('exists');
    expect(again.transfer?.seq).toBe(1);
    expect(engine.findAccount(a.id)?.dP).toBe(1050n);

    const diff = tx({
      id,
      debitAccountId: a.id,
      creditAccountId: b.id,
      amount: 999n,
      reference: 'X',
    });
    expect(diff.code).toBe('exists_with_different_fields');
    expect(diff.detail).toContain('amount, reference');
  });

  it.each<[ResultCode, number]>([
    ['created', 201],
    ['exists', 200],
    ['exists_with_different_fields', 409],
    ['amount_must_be_positive', 400],
    ['linked_not_allowed', 400],
    ['debit_account_not_found', 404],
    ['pending_transfer_not_found', 404],
    ['exceeds_credits', 422],
    ['pending_transfer_has_different_amount', 422],
    ['overflows_balance', 422],
  ])('maps %s to HTTP %i', (code, status) => {
    expect(statusForResult(code)).toBe(status);
  });

  it('returns every validation code in the documented order', () => {
    const { engine, account, tx } = setup();
    const a = account();
    const b = account();
    const eur = account(978);
    const closed = account();
    engine.closeAccount(closed.id);
    const base = { debitAccountId: a.id, creditAccountId: b.id, amount: 10n };
    const code = (p: Parameters<typeof tx>[0]) => tx(p).code;

    expect(code({ ...base, id: NIL_UUID })).toBe('id_must_not_be_nil');
    expect(code({ ...base, flags: { pending: true, postPendingTransfer: true } })).toBe(
      'flags_are_mutually_exclusive',
    );
    expect(code({ ...base, flags: { postPendingTransfer: true } })).toBe('pending_id_required');
    expect(code({ ...base, pendingId: uid() })).toBe('pending_id_must_be_null');
    expect(code({ ...base, timeoutSeconds: 5 })).toBe('timeout_reserved_for_pending');
    expect(code({ ...base, flags: { linked: true } })).toBe('linked_not_allowed');
    expect(code({ ...base, debitAccountId: uid() })).toBe('debit_account_not_found');
    expect(code({ ...base, creditAccountId: uid() })).toBe('credit_account_not_found');
    expect(code({ ...base, creditAccountId: a.id })).toBe('accounts_must_be_different');
    expect(code({ ...base, creditAccountId: eur.id })).toBe('ledger_must_match');
    expect(code({ ...base, ledger: 978 })).toBe('transfer_must_have_same_ledger_as_accounts');
    expect(code({ ...base, amount: 0n })).toBe('amount_must_be_positive');
    expect(code({ ...base, debitAccountId: closed.id })).toBe('debit_account_closed');
    expect(code({ ...base, creditAccountId: closed.id })).toBe('credit_account_closed');
    // Nothing above changed any balance.
    expect(engine.allTransfers()).toHaveLength(0);
  });

  it('enforces balance limits, counting pending debits', () => {
    const { engine, account, tx } = setup();
    const funding = account();
    const wallet = account(840, { debitsMustNotExceedCredits: true });
    const capped = account(840, { creditsMustNotExceedDebits: true });
    expect(tx({ debitAccountId: funding.id, creditAccountId: wallet.id, amount: 100n }).code).toBe(
      'created',
    );
    expect(tx({ debitAccountId: wallet.id, creditAccountId: funding.id, amount: 101n }).code).toBe(
      'exceeds_credits',
    );
    expect(
      tx({
        debitAccountId: wallet.id,
        creditAccountId: funding.id,
        amount: 60n,
        flags: { pending: true },
      }).code,
    ).toBe('created');
    // 60 pending + 41 > 100 posted credits.
    expect(tx({ debitAccountId: wallet.id, creditAccountId: funding.id, amount: 41n }).code).toBe(
      'exceeds_credits',
    );
    expect(tx({ debitAccountId: wallet.id, creditAccountId: funding.id, amount: 40n }).code).toBe(
      'created',
    );
    expect(tx({ debitAccountId: funding.id, creditAccountId: capped.id, amount: 1n }).code).toBe(
      'exceeds_debits',
    );
    expect(engine.findAccount(wallet.id)).toMatchObject({ dp: 60n, dP: 40n, cP: 100n });
  });

  it('rejects overflow of a 64-bit counter', () => {
    const { account, tx } = setup();
    const a = account();
    const b = account();
    expect(tx({ debitAccountId: a.id, creditAccountId: b.id, amount: MAX_I64 }).code).toBe(
      'created',
    );
    expect(tx({ debitAccountId: a.id, creditAccountId: b.id, amount: 1n }).code).toBe(
      'overflows_balance',
    );
  });
});

describe('two-phase transfers', () => {
  function withPending(amount = 1000n, timeoutSeconds = 0) {
    const s = setup();
    const a = s.account(840, { history: true });
    const b = s.account(840, { history: true });
    const p = s.tx({
      debitAccountId: a.id,
      creditAccountId: b.id,
      amount,
      flags: { pending: true },
      timeoutSeconds,
      code: 7,
    });
    expect(p.code).toBe('created');
    return { ...s, a, b, pendingId: p.id, pending: p.transfer! };
  }

  it('holds the amount as pending and posts the full amount with amount 0', () => {
    const { engine, a, b, tx, pendingId } = withPending();
    expect(engine.findAccount(a.id)).toMatchObject({ dp: 1000n, dP: 0n });
    const post = tx({ pendingId, amount: 0n, flags: { postPendingTransfer: true } });
    expect(post.code).toBe('created');
    expect(post.transfer).toMatchObject({
      amount: 1000n,
      debitAccountId: a.id,
      creditAccountId: b.id,
      code: 7,
    });
    expect(engine.findAccount(a.id)).toMatchObject({ dp: 0n, dP: 1000n });
    expect(engine.findAccount(b.id)).toMatchObject({ cp: 0n, cP: 1000n });
    expect(engine.findTransfer(pendingId)?.pendingStatus).toBe('POSTED');
    // Replaying the same post (amount 0 = full) is an idempotent "exists".
    const replay = tx({ id: post.id, pendingId, amount: 0n, flags: { postPendingTransfer: true } });
    expect(replay.code).toBe('exists');
    expect(tx({ pendingId, flags: { postPendingTransfer: true } }).code).toBe(
      'pending_transfer_already_posted',
    );
    expect(tx({ pendingId, flags: { voidPendingTransfer: true } }).code).toBe(
      'pending_transfer_already_posted',
    );
  });

  it('posts partially and releases the remainder', () => {
    const { engine, a, b, tx, pendingId } = withPending();
    expect(tx({ pendingId, amount: 1001n, flags: { postPendingTransfer: true } }).code).toBe(
      'exceeds_pending_transfer_amount',
    );
    const post = tx({ pendingId, amount: 400n, flags: { postPendingTransfer: true } });
    expect(post.code).toBe('created');
    expect(post.transfer?.amount).toBe(400n);
    expect(engine.findAccount(a.id)).toMatchObject({ dp: 0n, dP: 400n });
    expect(engine.findAccount(b.id)).toMatchObject({ cp: 0n, cP: 400n });
  });

  it('voids only the full amount, and then cannot be voided again', () => {
    const { engine, a, tx, pendingId } = withPending();
    expect(tx({ pendingId, amount: 10n, flags: { voidPendingTransfer: true } }).code).toBe(
      'pending_transfer_has_different_amount',
    );
    expect(tx({ pendingId, amount: 0n, flags: { voidPendingTransfer: true } }).code).toBe(
      'created',
    );
    expect(engine.findAccount(a.id)).toMatchObject({ dp: 0n, dP: 0n });
    expect(engine.findTransfer(pendingId)?.pendingStatus).toBe('VOIDED');
    expect(tx({ pendingId, flags: { voidPendingTransfer: true } }).code).toBe(
      'pending_transfer_already_voided',
    );
  });

  it('checks inherited fields against the pending transfer', () => {
    const { account, a, b, tx, pendingId } = withPending();
    const other = account();
    const post = { pendingId, flags: { postPendingTransfer: true } };
    expect(tx({ ...post, debitAccountId: other.id }).code).toBe(
      'pending_transfer_has_different_debit_account_id',
    );
    expect(tx({ ...post, creditAccountId: other.id }).code).toBe(
      'pending_transfer_has_different_credit_account_id',
    );
    expect(tx({ ...post, ledger: 978 }).code).toBe('pending_transfer_has_different_ledger');
    expect(tx({ ...post, code: 8 }).code).toBe('pending_transfer_has_different_code');
    expect(tx({ ...post, pendingId: uid() }).code).toBe('pending_transfer_not_found');
    const plain = tx({ debitAccountId: a.id, creditAccountId: b.id, amount: 5n });
    expect(tx({ ...post, pendingId: plain.id }).code).toBe('pending_transfer_not_pending');
    expect(
      tx({ ...post, debitAccountId: a.id, creditAccountId: b.id, ledger: 840, code: 7 }).code,
    ).toBe('created');
  });

  it('expires after the timeout: no post, counters released, history and activity recorded', () => {
    const { engine, a, b, tx, now, pendingId, pending } = withPending(1000n, 60);
    expect(pending.expiresAt).toBe(pending.timestamp + 60_000);
    const seen: string[] = [];
    engine.onActivity((i) => seen.push(i.type));
    // Past the deadline but before the job ran: post is refused.
    expect(
      engine.submit(
        transferInput({ id: uid(), pendingId, flags: { postPendingTransfer: true } }),
        now() + 61_000,
      ).code,
    ).toBe('pending_transfer_expired');
    expect(engine.expireDue(now() + 30_000)).toBe(0);
    expect(engine.expireDue(now() + 61_000)).toBe(1);
    expect(engine.findTransfer(pendingId)?.pendingStatus).toBe('EXPIRED');
    expect(engine.findAccount(a.id)).toMatchObject({ dp: 0n, dP: 0n });
    expect(engine.findAccount(b.id)).toMatchObject({ cp: 0n, cP: 0n });
    expect(seen).toEqual(['transfer.expired']);
    const history = engine.accountBalances(a.id, 10, null).items;
    expect(history[0]).toMatchObject({
      transferId: pendingId,
      seq: String(pending.seq),
      debitsPending: '0',
    });
    expect(history[1]).toMatchObject({ transferId: pendingId, debitsPending: '1000' });
    expect(tx({ pendingId, flags: { voidPendingTransfer: true } }).code).toBe(
      'pending_transfer_expired',
    );
    expect(engine.reconciliation(now()).balanced).toBe(true);
  });

  it('timeout 0 means no expiry', () => {
    const { engine, now, pending } = withPending(1000n, 0);
    expect(pending.expiresAt).toBeNull();
    expect(engine.expireDue(now() + 10 * 365 * 86_400_000)).toBe(0);
  });
});

describe('linked batches', () => {
  it('applies a chain atomically and rolls back every item when one fails', () => {
    const { engine, account, tick } = setup();
    const src = account();
    const wallet = account(840, { debitsMustNotExceedCredits: true });
    const dst = account();
    engine.submit(
      transferInput({
        id: uid(),
        debitAccountId: src.id,
        creditAccountId: wallet.id,
        amount: 50n,
        ledger: 840,
        code: 1,
      }),
      tick(),
    );
    const seqBefore = engine.allTransfers().length;
    const results = engine.submitBatch(
      [
        transferInput({
          id: uid(),
          debitAccountId: src.id,
          creditAccountId: dst.id,
          amount: 10n,
          ledger: 840,
          code: 1,
          flags: { linked: true },
        }),
        transferInput({
          id: uid(),
          debitAccountId: wallet.id,
          creditAccountId: dst.id,
          amount: 80n,
          ledger: 840,
          code: 1,
          flags: { linked: true },
        }),
        transferInput({
          id: uid(),
          debitAccountId: src.id,
          creditAccountId: dst.id,
          amount: 1n,
          ledger: 840,
          code: 1,
        }),
        // A separate, independent chain of one.
        transferInput({
          id: uid(),
          debitAccountId: src.id,
          creditAccountId: dst.id,
          amount: 2n,
          ledger: 840,
          code: 1,
        }),
      ],
      tick(),
    );
    expect(results.map((r) => r.code)).toEqual([
      'linked_event_failed',
      'exceeds_credits',
      'linked_event_failed',
      'created',
    ]);
    expect(results.map((r) => r.index)).toEqual([0, 1, 2, 3]);
    expect(engine.allTransfers()).toHaveLength(seqBefore + 1);
    expect(engine.findAccount(dst.id)?.cP).toBe(2n);
    // The rolled-back chain's staged item consumed seq 2 (gap-tolerant, like bigserial).
    expect(engine.allTransfers().map((t) => t.seq)).toEqual([1, 3]);
  });

  it('fails an open chain with linked_event_chain_open', () => {
    const { engine, account, tick } = setup();
    const a = account();
    const b = account();
    const results = engine.submitBatch(
      [
        transferInput({
          id: uid(),
          debitAccountId: a.id,
          creditAccountId: b.id,
          amount: 1n,
          ledger: 840,
          code: 1,
        }),
        transferInput({
          id: uid(),
          debitAccountId: a.id,
          creditAccountId: b.id,
          amount: 1n,
          ledger: 840,
          code: 1,
          flags: { linked: true },
        }),
        transferInput({
          id: uid(),
          debitAccountId: a.id,
          creditAccountId: b.id,
          amount: 1n,
          ledger: 840,
          code: 1,
          flags: { linked: true },
        }),
      ],
      tick(),
    );
    expect(results.map((r) => r.code)).toEqual([
      'created',
      'linked_event_failed',
      'linked_event_chain_open',
    ]);
    expect(engine.allTransfers()).toHaveLength(1);
  });

  it('replays a fully committed chain as all "exists", but a partly known chain fails', () => {
    const { engine, account, tick } = setup();
    const a = account();
    const b = account();
    const chain = [
      transferInput({
        id: uid(),
        debitAccountId: a.id,
        creditAccountId: b.id,
        amount: 3n,
        ledger: 840,
        code: 1,
        flags: { linked: true },
      }),
      transferInput({
        id: uid(),
        debitAccountId: b.id,
        creditAccountId: a.id,
        amount: 1n,
        ledger: 840,
        code: 1,
      }),
    ];
    expect(engine.submitBatch(chain, tick()).map((r) => r.code)).toEqual(['created', 'created']);
    expect(engine.submitBatch(chain, tick()).map((r) => r.code)).toEqual(['exists', 'exists']);
    const mixed = [
      chain[0]!,
      transferInput({
        id: uid(),
        debitAccountId: b.id,
        creditAccountId: a.id,
        amount: 1n,
        ledger: 840,
        code: 1,
      }),
    ];
    expect(engine.submitBatch(mixed, tick()).map((r) => r.code)).toEqual([
      'exists',
      'linked_event_failed',
    ]);
    expect(engine.allTransfers()).toHaveLength(2);
  });

  it('can create and post a pending transfer inside one chain', () => {
    const { engine, account, tick } = setup();
    const a = account();
    const b = account();
    const pid = uid();
    const results = engine.submitBatch(
      [
        transferInput({
          id: pid,
          debitAccountId: a.id,
          creditAccountId: b.id,
          amount: 9n,
          ledger: 840,
          code: 1,
          flags: { pending: true, linked: true },
        }),
        transferInput({ id: uid(), pendingId: pid, flags: { postPendingTransfer: true } }),
      ],
      tick(),
    );
    expect(results.map((r) => r.code)).toEqual(['created', 'created']);
    expect(engine.findTransfer(pid)?.pendingStatus).toBe('POSTED');
    expect(engine.findAccount(a.id)).toMatchObject({ dp: 0n, dP: 9n });
  });

  it('a failed chain that resolves a pending transfer leaves it pending', () => {
    const { engine, account, tick } = setup();
    const a = account();
    const b = account();
    const p = engine.submit(
      transferInput({
        id: uid(),
        debitAccountId: a.id,
        creditAccountId: b.id,
        amount: 9n,
        ledger: 840,
        code: 1,
        flags: { pending: true },
      }),
      tick(),
    );
    const results = engine.submitBatch(
      [
        transferInput({
          id: uid(),
          pendingId: p.id,
          flags: { postPendingTransfer: true, linked: true },
        }),
        transferInput({
          id: uid(),
          debitAccountId: a.id,
          creditAccountId: a.id,
          amount: 1n,
          ledger: 840,
          code: 1,
        }),
      ],
      tick(),
    );
    expect(results.map((r) => r.code)).toEqual([
      'linked_event_failed',
      'accounts_must_be_different',
    ]);
    expect(engine.findTransfer(p.id)?.pendingStatus).toBe('PENDING');
    expect(engine.findAccount(a.id)).toMatchObject({ dp: 9n, dP: 0n });
  });
});

describe('conservation of money', () => {
  it('keeps sum(debits) == sum(credits) per ledger after random operations', () => {
    const r = mulberry32(7);
    const { engine, account, tick } = setup();
    const accts = [
      ...Array.from({ length: 6 }, () =>
        account(840, { debitsMustNotExceedCredits: r() < 0.5, history: true }),
      ),
      ...Array.from({ length: 4 }, () => account(978, { creditsMustNotExceedDebits: r() < 0.3 })),
    ];
    const pendings: string[] = [];
    const codes = new Set<string>();
    for (let i = 0; i < 1500; i++) {
      const now = tick();
      const x = r();
      if (x < 0.15 && pendings.length > 0) {
        const pid = pendings[Math.floor(r() * pendings.length)]!;
        const flags = r() < 0.6 ? { postPendingTransfer: true } : { voidPendingTransfer: true };
        const amount = flags.postPendingTransfer && r() < 0.3 ? BigInt(Math.floor(r() * 500)) : 0n;
        codes.add(
          engine.submit(transferInput({ id: uid(), pendingId: pid, amount, flags }), now).code,
        );
      } else if (x < 0.2) {
        engine.expireDue(now + Math.floor(r() * 120_000));
      } else {
        const batch = Array.from({ length: 1 + Math.floor(r() * 4) }, (_, k) => {
          const d = accts[Math.floor(r() * accts.length)]!;
          const c = accts[Math.floor(r() * accts.length)]!;
          const pending = r() < 0.25;
          return transferInput({
            id: uid(),
            debitAccountId: d.id,
            creditAccountId: c.id,
            amount: BigInt(Math.floor(r() * 1000)),
            ledger: r() < 0.95 ? d.ledger : 978,
            code: 1 + k,
            flags: { pending, linked: r() < 0.4 },
            timeoutSeconds: pending && r() < 0.5 ? 1 + Math.floor(r() * 60) : 0,
          });
        });
        batch[batch.length - 1]!.flags.linked = r() < 0.1; // sometimes leave the chain open
        for (const res of engine.submitBatch(batch, now)) {
          codes.add(res.code);
          if (res.code === 'created' && res.transfer?.flags.pending) pendings.push(res.id);
        }
      }
      for (const ledger of [840, 978]) {
        const s = sums(engine, ledger);
        expect(s.dP).toBe(s.cP);
        expect(s.dp).toBe(s.cp);
      }
    }
    for (const a of engine.allAccounts()) {
      if (a.flags.debitsMustNotExceedCredits) expect(a.dp + a.dP).toBeLessThanOrEqual(a.cP);
      if (a.flags.creditsMustNotExceedDebits) expect(a.cp + a.cP).toBeLessThanOrEqual(a.dP);
    }
    const recon = engine.reconciliation(Date.now());
    expect(recon.accountMismatches).toEqual([]);
    expect(recon.balanced).toBe(true);
    // The random walk exercised a good spread of outcomes.
    for (const c of [
      'created',
      'exceeds_credits',
      'linked_event_failed',
      'accounts_must_be_different',
      'pending_transfer_already_posted',
    ]) {
      expect(codes).toContain(c);
    }
  });

  it('survives a snapshot round trip exactly', () => {
    const { engine, account, tx } = setup();
    const a = account(840, { history: true });
    const b = account();
    tx({ debitAccountId: a.id, creditAccountId: b.id, amount: 12n });
    tx({
      debitAccountId: a.id,
      creditAccountId: b.id,
      amount: 5n,
      flags: { pending: true },
      timeoutSeconds: 30,
    });
    const restored = LedgerEngine.restore(JSON.parse(JSON.stringify(engine.snapshot())));
    expect(JSON.stringify(restored.snapshot())).toBe(JSON.stringify(engine.snapshot()));
    expect(restored.findAccount(a.id)).toMatchObject({ dP: 12n, dp: 5n });
    expect(restored.dueForExpiry(Date.now() + 365 * 86_400_000)).toHaveLength(1);
  });
});

describe('accounts and reads', () => {
  it('creates accounts idempotently and validates the ledger', () => {
    const { engine, tick } = setup();
    const input = {
      id: uid(),
      ledger: 840,
      code: 2,
      name: 'Alice wallet',
      flags: { ...NO_ACCOUNT_FLAGS, history: true },
    };
    expect(engine.createAccount(input, tick()).created).toBe(true);
    expect(engine.createAccount(input, tick()).created).toBe(false);
    expect(() => engine.createAccount({ ...input, name: 'Bob', code: 3 }, tick())).toThrow(
      expect.objectContaining({
        status: 409,
        code: 'exists_with_different_fields',
        message: expect.stringContaining('code, name'),
      }),
    );
    expect(() => engine.createAccount({ ...input, id: uid(), ledger: 999 }, tick())).toThrow(
      expect.objectContaining({ status: 422, code: 'ledger_not_found' }),
    );
  });

  it('pages accounts newest first with opaque keyset cursors', () => {
    const { engine, account } = setup();
    const created = Array.from({ length: 7 }, () => account());
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const page = engine.listAccounts(3, cursor);
      seen.push(...page.items.map((a) => a.id));
      cursor = page.nextCursor;
      pages++;
    } while (cursor);
    expect(pages).toBe(3);
    expect(seen).toEqual(created.map((a) => a.id).reverse());
    expect(() => engine.listAccounts(0, null)).toThrow(DemoApiError);
    expect(() => engine.listAccounts(201, null)).toThrow(
      expect.objectContaining({ code: 'invalid_request' }),
    );
    expect(() => engine.listAccounts(10, 'not-a-cursor!')).toThrow(
      expect.objectContaining({ code: 'invalid_request' }),
    );
    expect(() => engine.listAccounts(10, encodeLongCursor(5))).toThrow(DemoApiError);
  });

  it('pages transfers and an account’s transfers by seq, filtered by pending status', () => {
    const { engine, account, tx } = setup();
    const a = account(840, { history: true });
    const b = account();
    const c = account();
    for (let i = 0; i < 5; i++)
      tx({ debitAccountId: a.id, creditAccountId: b.id, amount: BigInt(i + 1) });
    tx({ debitAccountId: b.id, creditAccountId: c.id, amount: 1n, flags: { pending: true } });
    const p1 = engine.listTransfers(null, 4, null);
    expect(p1.items.map((t) => t.seq)).toEqual(['6', '5', '4', '3']);
    expect(decodeLongCursor(p1.nextCursor!)).toBe(3);
    const p2 = engine.listTransfers(null, 4, p1.nextCursor);
    expect(p2.items.map((t) => t.seq)).toEqual(['2', '1']);
    expect(p2.nextCursor).toBeNull();
    expect(engine.listTransfers('PENDING', 10, null).items.map((t) => t.seq)).toEqual(['6']);
    expect(engine.accountTransfers(a.id, 2, null).items.map((t) => t.seq)).toEqual(['5', '4']);
    expect(engine.accountTransfers(c.id, 50, null).items).toHaveLength(1);
    const balances = engine.accountBalances(a.id, 50, null).items;
    expect(balances).toHaveLength(5);
    expect(balances[0]).toMatchObject({ seq: '5', debitsPosted: '15' });
    expect(() => engine.accountBalances(b.id, 50, null)).toThrow(
      expect.objectContaining({ status: 422, code: 'history_not_enabled' }),
    );
    expect(() => engine.getAccount(uid())).toThrow(
      expect.objectContaining({ status: 404, code: 'account_not_found' }),
    );
    expect(() => engine.getTransfer(uid())).toThrow(
      expect.objectContaining({ status: 404, code: 'transfer_not_found' }),
    );
  });

  it('records activity newest first in the backend’s summary format', () => {
    const { engine, account, tx } = setup();
    const a = account();
    const b = account();
    tx({ debitAccountId: a.id, creditAccountId: b.id, amount: 1050n });
    const items = engine.activity(5);
    expect(items.map((i) => i.type)).toEqual([
      'transfer.created',
      'account.created',
      'account.created',
    ]);
    expect(items[0]).toMatchObject({
      amount: '1050',
      ledger: 840,
      summary: 'Transfer created: 1050 (ledger 840)',
      accountId: null,
    });
    expect(items[1]).toMatchObject({ transferId: null, amount: null, accountId: b.id });
    expect(engine.activitySince(items[1]!.eventId)?.map((i) => i.type)).toEqual([
      'transfer.created',
    ]);
  });
});
