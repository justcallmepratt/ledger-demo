/**
 * The demo backend's process state: one engine per browser tab, lazily seeded, persisted to
 * localStorage (falls back to memory), an activity hub for SSE subscribers, and the gentle
 * background simulation of the marketplace.
 */
import type { ActivityItem } from '../api/models';
import { LedgerEngine, type EngineSnapshot } from './ledger-engine';
import { DEFAULT_SEED, Marketplace, buildDirectory, seedDemo, type Directory } from './seed';

export const STORAGE_KEY = 'ledger.demo.v1';
const STORAGE_VERSION = 1;
/** Stored demos older than this are re-seeded so the history stays "recent". */
const STALE_AFTER_MS = 30 * 86_400_000;
const PERSIST_DEBOUNCE_MS = 1000;

interface Stored {
  v: number;
  savedAt: number;
  seed: number;
  orderNo: number;
  engine: EngineSnapshot;
}

export interface Runtime {
  engine: LedgerEngine;
  directory: Directory;
  market: Marketplace;
}

export interface DemoConfig {
  /** Simulated network latency range in ms. Default [40, 120]. */
  latency: [number, number];
  /** Delay between background simulation steps in ms. Default [2000, 5000]. */
  simulationInterval: [number, number];
  /** Run the background marketplace simulation while a stream is open. Default true. */
  simulate: boolean;
  /** Clock (ms). */
  now: () => number;
}

export const config: DemoConfig = {
  latency: [40, 120],
  simulationInterval: [2000, 5000],
  simulate: true,
  now: () => Date.now(),
};

/** Overrides demo settings (tests use this to remove latency and pin the clock). */
export function configureDemo(patch: Partial<DemoConfig>): void {
  Object.assign(config, patch);
}

export function randomUuid(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  let s = '';
  for (let i = 0; i < 32; i++) {
    let n = Math.floor(Math.random() * 16);
    if (i === 12) n = 4;
    if (i === 16) n = 8 + (n & 3);
    s += n.toString(16);
    if (i === 7 || i === 11 || i === 15 || i === 19) s += '-';
  }
  return s;
}

// ---------------------------------------------------------------- storage

function storage(): Storage | null {
  try {
    const s = globalThis.localStorage;
    return s ?? null;
  } catch {
    return null; // e.g. disabled cookies / opaque origin
  }
}

let storageBroken = false;

function load(): Stored | null {
  const s = storage();
  if (!s) return null;
  try {
    const raw = s.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Stored;
    if (parsed?.v !== STORAGE_VERSION || !parsed.engine) return null;
    if (config.now() - parsed.savedAt > STALE_AFTER_MS) return null;
    return parsed;
  } catch {
    return null;
  }
}

function save(rt: Runtime): void {
  if (storageBroken) return;
  const s = storage();
  if (!s) return;
  const stored: Stored = {
    v: STORAGE_VERSION,
    savedAt: config.now(),
    seed: DEFAULT_SEED,
    orderNo: rt.market.orderNo,
    engine: rt.engine.snapshot(),
  };
  try {
    s.setItem(STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // Quota exceeded or storage unavailable: keep going in memory for this tab.
    storageBroken = true;
    try {
      s.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;

/** Persists soon (debounced): the snapshot of a few thousand transfers is not free. */
export function schedulePersist(): void {
  if (persistTimer !== null || !current) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    if (current) save(current);
  }, PERSIST_DEBOUNCE_MS);
}

export function flushPersist(): void {
  if (persistTimer !== null) clearTimeout(persistTimer);
  persistTimer = null;
  if (current) save(current);
}

// ---------------------------------------------------------------- runtime

let current: Runtime | null = null;
let detachEngine: (() => void) | null = null;
let pagehideHooked = false;

/** The demo state, loading it from storage or seeding it on first use. */
export function runtime(): Runtime {
  if (current) return current;
  const stored = load();
  let engine: LedgerEngine;
  let orderNo: number;
  let fresh = false;
  if (stored) {
    try {
      engine = LedgerEngine.restore(stored.engine, { uuid: randomUuid });
      orderNo = stored.orderNo;
    } catch {
      ({ engine, orderNo } = freshEngine());
      fresh = true;
    }
  } else {
    ({ engine, orderNo } = freshEngine());
    fresh = true;
  }
  const directory = buildDirectory(DEFAULT_SEED);
  const market = new Marketplace(engine, directory, Math.random, randomUuid, orderNo);
  current = { engine, directory, market };
  detachEngine = engine.onActivity((item) => hub.publish(item));
  if (fresh) save(current);
  if (!pagehideHooked && typeof window !== 'undefined') {
    pagehideHooked = true;
    window.addEventListener('pagehide', flushPersist);
  }
  return current;
}

function freshEngine(): { engine: LedgerEngine; orderNo: number } {
  const { engine } = seedDemo({ seed: DEFAULT_SEED, anchor: config.now() });
  engine.setUuid(randomUuid);
  // Continue the order numbers after the seeded ones, roughly.
  return { engine, orderNo: 104_000 + engine.allTransfers().length };
}

/** Throws away this visitor's demo state and storage. The next request re-seeds. */
export function resetDemo(): void {
  if (persistTimer !== null) clearTimeout(persistTimer);
  persistTimer = null;
  detachEngine?.();
  detachEngine = null;
  current = null;
  storageBroken = false;
  try {
    storage()?.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

/** Runs the pending-expiry job (the backend runs it every 5 s; the demo runs it lazily). */
export function runExpiry(rt: Runtime): void {
  if (rt.engine.expireDue(config.now()) > 0) schedulePersist();
}

// ---------------------------------------------------------------- activity hub + simulation

type Subscriber = (item: ActivityItem) => void;

class ActivityHub {
  private readonly subs = new Set<Subscriber>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private visibilityHooked = false;

  publish(item: ActivityItem): void {
    for (const s of this.subs) s(item);
  }

  subscribe(sub: Subscriber): () => void {
    this.subs.add(sub);
    this.hookVisibility();
    this.reschedule();
    return () => {
      this.subs.delete(sub);
      this.reschedule();
    };
  }

  get subscribers(): number {
    return this.subs.size;
  }

  private hookVisibility(): void {
    if (this.visibilityHooked || typeof document === 'undefined') return;
    this.visibilityHooked = true;
    document.addEventListener('visibilitychange', () => this.reschedule());
  }

  private shouldRun(): boolean {
    const hidden = typeof document !== 'undefined' && document.hidden;
    return config.simulate && this.subs.size > 0 && !hidden;
  }

  /** Starts or stops the simulation timer to match subscribers and page visibility. */
  reschedule(): void {
    if (!this.shouldRun()) {
      if (this.timer !== null) clearTimeout(this.timer);
      this.timer = null;
      return;
    }
    if (this.timer !== null) return;
    const [min, max] = config.simulationInterval;
    this.timer = setTimeout(
      () => {
        this.timer = null;
        if (!this.shouldRun()) return;
        try {
          simulateStep(runtime(), config.now());
        } catch {
          // A failed step must never take the demo down.
        }
        this.reschedule();
      },
      min + Math.random() * (max - min),
    );
  }
}

export const hub = new ActivityHub();

/**
 * One background marketplace event, applied through the engine: mostly purchases, plus
 * top-ups, card authorisations and their capture/void, refunds and the odd instant payout.
 */
export function simulateStep(rt: Runtime, now: number, rng: () => number = Math.random): void {
  const { engine, directory: dir, market } = rt;
  engine.expireDue(now);
  const buyers = dir.buyers.filter((b) => b.wallets.every((w) => engine.findAccount(w.id)));
  const r = rng();
  if (buyers.length === 0) return;
  const buyer = buyers[Math.floor(rng() * buyers.length)]!;
  const wallet = buyer.wallets[0]!;
  if (r < 0.5) {
    const m = market.pickMerchant(wallet.ledger);
    const price = market.randomPrice(m);
    if (market.available(wallet.id) < market.priceInWallet(wallet, m, price)) {
      market.topUp(wallet, now);
    } else {
      market.purchase(wallet, m, now, price);
    }
  } else if (r < 0.62) {
    market.topUp(wallet, now);
  } else if (r < 0.76) {
    const m = dir.merchants[Math.floor(rng() * dir.merchants.length)]!;
    market.cardCheckout(m, now);
  } else if (r < 0.94) {
    // Resolve the oldest open card authorisation that is at least a few seconds old.
    const open = engine
      .allTransfers()
      .find(
        (t) =>
          t.pendingStatus === 'PENDING' &&
          t.reference?.startsWith('AUTH-') &&
          now - t.timestamp > 5000,
      );
    if (open) {
      if (rng() < 0.85) market.capture(open.id, now, rng() < 0.06);
      else market.voidAuth(open.id, now);
    } else {
      market.topUp(wallet, now);
    }
  } else if (r < 0.97) {
    const m = market.pickMerchant(wallet.ledger);
    if (m.ledger === wallet.ledger) {
      const price = market.randomPrice(m);
      if (market.available(m.payableId) >= price)
        market.refund(wallet, m, price, `${market.nextOrder()}`, now);
      else market.topUp(wallet, now);
    } else {
      market.topUp(wallet, now);
    }
  } else {
    const m = dir.merchants[Math.floor(rng() * dir.merchants.length)]!;
    if (
      !market.payout(
        m,
        now,
        `INSTANT-${new Date(now).toISOString().slice(0, 10).replace(/-/g, '')}`,
      )
    ) {
      market.topUp(wallet, now);
    }
  }
  schedulePersist();
}
