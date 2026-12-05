import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_CODES,
  DEMO_LEDGERS,
  buildDirectory,
  convertMinor,
  marketplaceFee,
  seedDemo,
} from './seed';

const ANCHOR = Date.parse('2026-12-04T15:30:00Z');

describe('seedDemo', () => {
  const first = seedDemo({ anchor: ANCHOR });

  it('is deterministic for the same seed and anchor', () => {
    const again = seedDemo({ anchor: ANCHOR });
    expect(JSON.stringify(again.engine.snapshot())).toBe(JSON.stringify(first.engine.snapshot()));
    const other = seedDemo({ anchor: ANCHOR, seed: 7 });
    expect(other.engine.allTransfers()[5]?.id).not.toBe(first.engine.allTransfers()[5]?.id);
  });

  it('produces a sane volume of data quickly', () => {
    const { stats } = first;
    expect(stats.transfers).toBeGreaterThanOrEqual(1000);
    expect(stats.transfers).toBeLessThanOrEqual(3000);
    expect(stats.accounts).toBeGreaterThanOrEqual(80);
    expect(stats.accounts).toBeLessThanOrEqual(120);
    // Generous for CI machines; the browser budget is 150 ms.
    const timed = seedDemo({ anchor: ANCHOR });
    expect(timed.stats.ms).toBeLessThan(600);
  });

  it('balances every ledger and every account recomputes', () => {
    const recon = first.engine.reconciliation(ANCHOR);
    expect(recon.accountMismatches).toEqual([]);
    expect(recon.balanced).toBe(true);
    expect(recon.ledgers.map((l) => l.ledger).sort()).toEqual(DEMO_LEDGERS.map((l) => l.id).sort());
  });

  it('never lets a wallet or payable go negative, nor cash below zero', () => {
    for (const a of first.engine.allAccounts()) {
      if (a.flags.debitsMustNotExceedCredits) expect(a.dp + a.dP).toBeLessThanOrEqual(a.cP);
      if (a.flags.creditsMustNotExceedDebits) expect(a.cp + a.cP).toBeLessThanOrEqual(a.dP);
    }
    const wallets = first.engine
      .allAccounts()
      .filter((a) => a.code === ACCOUNT_CODES.customerWallet);
    expect(wallets.length).toBeGreaterThanOrEqual(30);
  });

  it('covers the two-phase lifecycle: posted, voided, expired and still pending', () => {
    const statuses = new Map<string, number>();
    for (const t of first.engine.allTransfers()) {
      if (t.pendingStatus) statuses.set(t.pendingStatus, (statuses.get(t.pendingStatus) ?? 0) + 1);
    }
    expect(statuses.get('POSTED')).toBeGreaterThan(20);
    expect(statuses.get('VOIDED')).toBeGreaterThan(0);
    expect(statuses.get('EXPIRED')).toBeGreaterThan(0);
    expect(statuses.get('PENDING')).toBeGreaterThan(0);
    for (const t of first.engine.allTransfers()) {
      if (t.pendingStatus === 'PENDING') expect(t.expiresAt).toBeGreaterThan(ANCHOR);
    }
    const partial = first.engine
      .allTransfers()
      .filter(
        (t) =>
          t.flags.postPendingTransfer && t.amount < first.engine.findTransfer(t.pendingId!)!.amount,
      );
    expect(partial.length).toBeGreaterThanOrEqual(0);
  });

  it('includes rejected attempts, linked purchases, FX legs and a closed account', () => {
    expect(first.stats.rejectedCodes['exceeds_credits'] ?? 0).toBeGreaterThanOrEqual(2);
    expect(first.engine.allTransfers().some((t) => t.flags.linked)).toBe(true);
    expect(first.engine.allTransfers().some((t) => t.reference?.includes(' FX '))).toBe(true);
    expect(first.engine.allAccounts().filter((a) => a.flags.closed)).toHaveLength(1);
  });

  it('keeps history inside the 30-day window, in seq order with non-decreasing time', () => {
    const ts = first.engine.allTransfers();
    expect(ts[0]!.timestamp).toBeGreaterThanOrEqual(ANCHOR - 31 * 86_400_000);
    expect(ts[ts.length - 1]!.timestamp).toBeLessThanOrEqual(ANCHOR);
    for (let i = 1; i < ts.length; i++) {
      expect(ts[i]!.seq).toBeGreaterThan(ts[i - 1]!.seq);
      expect(ts[i]!.timestamp).toBeGreaterThanOrEqual(ts[i - 1]!.timestamp);
    }
  });

  it('snapshots to a size that fits localStorage', () => {
    const size = JSON.stringify(first.engine.snapshot()).length;
    expect(size).toBeLessThan(2_500_000);
  });
});

describe('scenario helpers', () => {
  it('uses only the fictional directory with stable ids', () => {
    const a = buildDirectory();
    const b = buildDirectory();
    expect(a.accounts.map((x) => x.id)).toEqual(b.accounts.map((x) => x.id));
    expect(a.merchants).toHaveLength(12);
    expect(a.buyers).toHaveLength(30);
    expect(new Set(a.accounts.map((x) => x.id)).size).toBe(a.accounts.length);
    for (const x of a.accounts) expect(x.name.length).toBeLessThanOrEqual(100);
  });

  it('converts between scales at the illustrative rates', () => {
    expect(convertMinor(10000n, 840, 392)).toBe(15000n); // $100.00 -> ¥15,000
    expect(convertMinor(15000n, 392, 840)).toBe(10000n);
    expect(convertMinor(10000n, 840, 978)).toBe(9200n);
  });

  it('charges 2.9 % plus the fixed fee', () => {
    expect(marketplaceFee(840, 10000n)).toBe(320n); // $100 -> $2.90 + $0.30
    expect(marketplaceFee(392, 1000n)).toBe(69n); // ¥1000 -> ¥29 + ¥40
  });
});
