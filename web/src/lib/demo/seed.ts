/**
 * Deterministic demo data: "Northwind Market", a fictional cross-border marketplace.
 *
 * Every name here (the marketplace, its bank "Harborline Bank", its card processor
 * "Tessellate Payments", buyers, merchants, staff) is invented. FX rates are fixed,
 * illustrative values, not market data.
 *
 * The same `Marketplace` flows drive both the seeded ~30-day history and the live background
 * simulation (demo-event-source.ts), so balances always come from real engine transfers.
 */
import type { AccountFlags, Ledger } from '../api/models';
import {
  LedgerEngine,
  NO_ACCOUNT_FLAGS,
  transferInput,
  type AccountRec,
  type ItemResult,
  type TransferInput,
  type TransferInputInit,
} from './ledger-engine';

// ---------------------------------------------------------------- randomness

/** mulberry32: small, fast, deterministic PRNG in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const HEX = '0123456789abcdef';

/** A version-4-shaped UUID drawn from `rng` (deterministic for a seeded rng). */
export function uuidFrom(rng: () => number): string {
  let s = '';
  for (let i = 0; i < 32; i++) {
    let n = Math.floor(rng() * 16);
    if (i === 12) n = 4;
    if (i === 16) n = 8 + (n & 3);
    s += HEX[n];
    if (i === 7 || i === 11 || i === 15 || i === 19) s += '-';
  }
  return s;
}

function pick<T>(rng: () => number, list: readonly T[]): T {
  return list[Math.floor(rng() * list.length)]!;
}

function between(rng: () => number, min: number, max: number): number {
  return min + rng() * (max - min);
}

// ---------------------------------------------------------------- reference data

export const DEMO_LEDGERS: Ledger[] = [
  { id: 840, currency: 'USD', assetScale: 2 },
  { id: 978, currency: 'EUR', assetScale: 2 },
  { id: 826, currency: 'GBP', assetScale: 2 },
  { id: 392, currency: 'JPY', assetScale: 0 },
  { id: 356, currency: 'INR', assetScale: 2 },
];

const USD = 840;
const EUR = 978;
const GBP = 826;
const JPY = 392;
const INR = 356;

const SCALE: Record<number, number> = { [USD]: 2, [EUR]: 2, [GBP]: 2, [JPY]: 0, [INR]: 2 };
const CURRENCY: Record<number, string> = {
  [USD]: 'USD',
  [EUR]: 'EUR',
  [GBP]: 'GBP',
  [JPY]: 'JPY',
  [INR]: 'INR',
};

/**
 * ILLUSTRATIVE fixed FX rates, units of currency per 1 USD, times 1e6. Not market data;
 * chosen to be in a plausible range and kept constant so the demo is reproducible.
 */
export const ILLUSTRATIVE_RATES_PER_USD_E6: Record<number, bigint> = {
  [USD]: 1_000_000n,
  [EUR]: 920_000n,
  [GBP]: 790_000n,
  [JPY]: 150_000_000n,
  [INR]: 84_000_000n,
};

/** Platform FX markup on cross-border purchases, in basis points (kept by the FX position). */
const FX_MARKUP_BPS = 100n;

/** Marketplace fee: 2.9 % plus a fixed amount per currency (minor units). */
const FEE_PER_MILLE = 29n;
const FEE_FIXED: Record<number, bigint> = {
  [USD]: 30n,
  [EUR]: 25n,
  [GBP]: 20n,
  [JPY]: 40n,
  [INR]: 500n,
};

/** Chart of accounts (account `code`). */
export const ACCOUNT_CODES = {
  operatingCash: 1010,
  processorClearing: 1110,
  chargebackReserve: 1310,
  fxPosition: 1510,
  customerWallet: 2010,
  merchantPayable: 2110,
  refundsClearing: 2210,
  foundersCapital: 3010,
  platformFeeRevenue: 4010,
  payrollExpense: 6010,
} as const;

/** Transfer `code`s. */
export const TRANSFER_CODES = {
  cardTopUp: 101,
  walletPurchase: 201,
  marketplaceFee: 202,
  cardCheckout: 203,
  merchantPayout: 301,
  refund: 401,
  fxConversion: 501,
  treasuryRebalance: 502,
  processorSettlement: 601,
  chargeback: 701,
  payroll: 801,
  capitalContribution: 901,
  walletCashOut: 902,
} as const;

/** Fixed UTC offsets (minutes) for November/December (no DST in this window). */
const TZ = {
  newYork: -300,
  chicago: -360,
  losAngeles: -480,
  london: 0,
  berlin: 60,
  tokyo: 540,
  kolkata: 330,
};
const HQ_TZ = TZ.newYork;

interface BuyerSpec {
  name: string;
  ledger: number;
  tz: number;
  second?: number;
}

const BUYERS: BuyerSpec[] = [
  { name: 'Maya Okafor', ledger: USD, tz: TZ.newYork },
  { name: 'Theo Lindgren', ledger: USD, tz: TZ.chicago, second: EUR },
  { name: 'Priya Raman', ledger: USD, tz: TZ.losAngeles },
  { name: 'Marcus Bellamy', ledger: USD, tz: TZ.newYork },
  { name: 'Elena Vasquez', ledger: USD, tz: TZ.losAngeles },
  { name: 'Jordan Whitfield', ledger: USD, tz: TZ.chicago },
  { name: 'Samira Haddad', ledger: USD, tz: TZ.newYork },
  { name: 'Caleb Brennan', ledger: USD, tz: TZ.newYork },
  { name: 'Lucia Moreno', ledger: USD, tz: TZ.losAngeles },
  { name: 'Owen Castellano', ledger: USD, tz: TZ.chicago },
  { name: 'Anouk de Vries', ledger: EUR, tz: TZ.berlin },
  { name: 'Matteo Galli', ledger: EUR, tz: TZ.berlin },
  { name: 'Clara Schäfer', ledger: EUR, tz: TZ.berlin },
  { name: 'Luc Fontaine', ledger: EUR, tz: TZ.berlin },
  { name: 'Inês Carvalho', ledger: EUR, tz: TZ.london },
  { name: 'Jonas Albrecht', ledger: EUR, tz: TZ.berlin },
  { name: 'Sofia Marchetti', ledger: EUR, tz: TZ.berlin },
  { name: 'Harriet Ashworth', ledger: GBP, tz: TZ.london },
  { name: 'Kwame Mensah', ledger: GBP, tz: TZ.london, second: USD },
  { name: 'Isla MacLeod', ledger: GBP, tz: TZ.london },
  { name: 'Rohan Mistry', ledger: GBP, tz: TZ.london },
  { name: 'Freya Holloway', ledger: GBP, tz: TZ.london },
  { name: 'Haruto Sato', ledger: JPY, tz: TZ.tokyo, second: USD },
  { name: 'Yui Nakamura', ledger: JPY, tz: TZ.tokyo },
  { name: 'Kenji Morita', ledger: JPY, tz: TZ.tokyo },
  { name: 'Aoi Takeda', ledger: JPY, tz: TZ.tokyo },
  { name: 'Ananya Iyer', ledger: INR, tz: TZ.kolkata, second: GBP },
  { name: 'Vikram Sethi', ledger: INR, tz: TZ.kolkata },
  { name: 'Meera Krishnan', ledger: INR, tz: TZ.kolkata },
  { name: 'Arjun Bhatia', ledger: INR, tz: TZ.kolkata },
];

/** A buyer who cashes out and closes their wallet mid-month (shows a closed account). */
const CHURNED_BUYER: BuyerSpec = { name: 'Bastien Leroy', ledger: EUR, tz: TZ.berlin };

interface MerchantSpec {
  name: string;
  short: string;
  ledger: number;
  /** Typical item price range, in major units of the merchant's currency. */
  min: number;
  max: number;
  tz: number;
  /** Relative popularity. */
  weight: number;
}

const MERCHANTS: MerchantSpec[] = [
  {
    name: 'Kestrel Coffee Roasters',
    short: 'KCR',
    ledger: USD,
    min: 4.5,
    max: 18,
    tz: TZ.newYork,
    weight: 5,
  },
  {
    name: 'Juniper Ceramics',
    short: 'JUN',
    ledger: USD,
    min: 30,
    max: 240,
    tz: TZ.losAngeles,
    weight: 3,
  },
  {
    name: 'Larkspur Letterpress',
    short: 'LRK',
    ledger: USD,
    min: 6,
    max: 45,
    tz: TZ.chicago,
    weight: 3,
  },
  {
    name: 'Oakhollow Woodworks',
    short: 'OAK',
    ledger: USD,
    min: 60,
    max: 480,
    tz: TZ.chicago,
    weight: 1.5,
  },
  {
    name: 'Fjordlight Knitwear',
    short: 'FJL',
    ledger: EUR,
    min: 45,
    max: 220,
    tz: TZ.berlin,
    weight: 2,
  },
  {
    name: 'Ember & Wick Candle Co.',
    short: 'EWC',
    ledger: EUR,
    min: 12,
    max: 48,
    tz: TZ.berlin,
    weight: 3,
  },
  {
    name: 'Saltmarsh Soap Co.',
    short: 'SMS',
    ledger: GBP,
    min: 5,
    max: 28,
    tz: TZ.london,
    weight: 3,
  },
  {
    name: 'Bramblegate Bindery',
    short: 'BGB',
    ledger: GBP,
    min: 18,
    max: 120,
    tz: TZ.london,
    weight: 1.5,
  },
  {
    name: 'Hanami Paper Studio',
    short: 'HPS',
    ledger: JPY,
    min: 800,
    max: 12000,
    tz: TZ.tokyo,
    weight: 2.5,
  },
  {
    name: 'Tidepool Print Works',
    short: 'TPW',
    ledger: JPY,
    min: 1500,
    max: 24000,
    tz: TZ.tokyo,
    weight: 1.5,
  },
  {
    name: 'Copperleaf Tea House',
    short: 'CTH',
    ledger: INR,
    min: 250,
    max: 2400,
    tz: TZ.kolkata,
    weight: 2.5,
  },
  {
    name: 'Marigold Spice Exchange',
    short: 'MSE',
    ledger: INR,
    min: 180,
    max: 3200,
    tz: TZ.kolkata,
    weight: 2,
  },
];

/** Monthly gross salaries (major units). Staff names are fictional. */
const STAFF: { name: string; ledger: number; monthly: number }[] = [
  { name: 'R. Ollivier', ledger: USD, monthly: 11_250 },
  { name: 'S. Okoro', ledger: USD, monthly: 9_400 },
  { name: 'D. Whitcombe', ledger: USD, monthly: 8_150 },
  { name: 'F. Arndt', ledger: USD, monthly: 7_300 },
  { name: 'I. Price', ledger: GBP, monthly: 5_900 },
  { name: 'T. Shah', ledger: GBP, monthly: 5_250 },
  { name: 'K. Menon', ledger: INR, monthly: 245_000 },
  { name: 'R. Desai', ledger: INR, monthly: 182_000 },
  { name: 'N. Kulkarni', ledger: INR, monthly: 136_500 },
];

/** Opening capital per ledger (major units). */
const CAPITAL: Record<number, number> = {
  [USD]: 400_000,
  [EUR]: 45_000,
  [GBP]: 90_000,
  [JPY]: 4_500_000,
  [INR]: 6_000_000,
};

/** Treasury keeps at least this much cash per ledger (major units), topping up from USD. */
const CASH_FLOOR: Record<number, number> = {
  [EUR]: 40_000,
  [GBP]: 30_000,
  [JPY]: 4_000_000,
  [INR]: 2_000_000,
};

/** Weekly treasury FX purchases with USD (major units). */
const TREASURY_WEEKLY: [number, number][] = [
  [EUR, 5_000],
  [GBP, 4_000],
  [JPY, 750_000],
  [INR, 300_000],
];

/** Wallet top-up denominations per ledger (major units). */
const TOP_UPS: Record<number, number[]> = {
  [USD]: [20, 25, 40, 50, 50, 75, 100, 100, 150, 200, 250],
  [EUR]: [20, 25, 30, 50, 50, 75, 100, 150, 200],
  [GBP]: [15, 20, 25, 40, 50, 50, 75, 100, 150],
  [JPY]: [3000, 5000, 5000, 10000, 10000, 20000, 30000],
  [INR]: [500, 1000, 1000, 2000, 2500, 5000, 10000],
};

const DAY = 86_400_000;
const MIN = 60_000;
/** Card authorisations hold for 7 days. */
export const AUTH_HOLD_SECONDS = 7 * 24 * 3600;

const major = (ledger: number, amount: number): bigint =>
  BigInt(Math.round(amount * 10 ** (SCALE[ledger] ?? 2)));

/** Converts minor units between ledgers at the illustrative rates, rounding half up. */
export function convertMinor(amount: bigint, from: number, to: number): bigint {
  const rFrom = ILLUSTRATIVE_RATES_PER_USD_E6[from]!;
  const rTo = ILLUSTRATIVE_RATES_PER_USD_E6[to]!;
  const num = amount * rTo * 10n ** BigInt(SCALE[to]!);
  const den = rFrom * 10n ** BigInt(SCALE[from]!);
  return (num * 2n + den) / (2n * den);
}

export function marketplaceFee(ledger: number, price: bigint): bigint {
  return (price * FEE_PER_MILLE + 500n) / 1000n + (FEE_FIXED[ledger] ?? 0n);
}

/** A realistic shelf price between min and max, skewed low, with "nice" endings. */
function shelfPrice(rng: () => number, ledger: number, min: number, max: number): bigint {
  const u = Math.pow(rng(), 1.6);
  const raw = Math.exp(Math.log(min) + u * (Math.log(max) - Math.log(min)));
  if (ledger === JPY) return BigInt(Math.max(100, Math.round(raw / 100) * 100));
  if (ledger === INR) return BigInt(Math.round(raw / 10) * 10) * 100n;
  const whole = Math.floor(raw);
  const cents = raw < 20 ? pick(rng, [0, 50, 50, 75, 95, 0, 25]) : pick(rng, [0, 0, 50, 95, 99, 0]);
  return BigInt(whole) * 100n + BigInt(cents);
}

// ---------------------------------------------------------------- directory

export interface LedgerBook {
  cash: string;
  clearing: string;
  chargebacks: string;
  fx: string;
  refunds: string;
  capital: string;
  fees: string;
  payroll: string | null;
}

export interface Wallet {
  id: string;
  ledger: number;
}

export interface Buyer {
  name: string;
  tz: number;
  wallets: Wallet[];
  /** Purchases per day on average. */
  rate: number;
}

export interface Merchant extends MerchantSpec {
  payableId: string;
}

export interface Directory {
  books: Record<number, LedgerBook>;
  buyers: Buyer[];
  merchants: Merchant[];
  churned: { name: string; tz: number; wallet: Wallet };
  accounts: AccountSpec[];
}

export interface AccountSpec {
  id: string;
  ledger: number;
  code: number;
  name: string;
  flags: AccountFlags;
  kind: 'system' | 'buyer' | 'merchant';
}

const FLAGS = {
  wallet: { ...NO_ACCOUNT_FLAGS, debitsMustNotExceedCredits: true, history: true },
  payable: { ...NO_ACCOUNT_FLAGS, debitsMustNotExceedCredits: true, history: true },
  cash: { ...NO_ACCOUNT_FLAGS, creditsMustNotExceedDebits: true, history: true },
  revenue: { ...NO_ACCOUNT_FLAGS, debitsMustNotExceedCredits: true, history: true },
  expense: { ...NO_ACCOUNT_FLAGS, creditsMustNotExceedDebits: true, history: true },
  equity: { ...NO_ACCOUNT_FLAGS, debitsMustNotExceedCredits: true },
  clearing: { ...NO_ACCOUNT_FLAGS, history: true },
  plain: { ...NO_ACCOUNT_FLAGS },
} satisfies Record<string, AccountFlags>;

/**
 * Every account of the scenario with stable ids. Depends only on `seed` (not on time), so
 * the live simulation can rebuild it after a reload from storage.
 */
export function buildDirectory(seed: number = DEFAULT_SEED): Directory {
  const rng = mulberry32(seed ^ 0x5eed1d5);
  const id = () => uuidFrom(rng);
  const accounts: AccountSpec[] = [];
  const add = (
    ledger: number,
    code: number,
    name: string,
    flags: AccountFlags,
    kind: AccountSpec['kind'],
  ) => {
    const spec = { id: id(), ledger, code, name, flags, kind };
    accounts.push(spec);
    return spec.id;
  };
  const books: Record<number, LedgerBook> = {};
  const C = ACCOUNT_CODES;
  for (const l of DEMO_LEDGERS) {
    const cur = l.currency;
    books[l.id] = {
      capital: add(l.id, C.foundersCapital, `Founders' capital (${cur})`, FLAGS.equity, 'system'),
      cash: add(
        l.id,
        C.operatingCash,
        `Operating cash · Harborline Bank (${cur})`,
        FLAGS.cash,
        'system',
      ),
      clearing: add(
        l.id,
        C.processorClearing,
        `Card settlement clearing · Tessellate Payments (${cur})`,
        FLAGS.clearing,
        'system',
      ),
      fees: add(
        l.id,
        C.platformFeeRevenue,
        `Platform fee revenue (${cur})`,
        FLAGS.revenue,
        'system',
      ),
      refunds: add(l.id, C.refundsClearing, `Refunds clearing (${cur})`, FLAGS.plain, 'system'),
      chargebacks: add(
        l.id,
        C.chargebackReserve,
        `Chargeback reserve (${cur})`,
        FLAGS.plain,
        'system',
      ),
      fx: add(l.id, C.fxPosition, `FX conversion position (${cur})`, FLAGS.plain, 'system'),
      payroll: STAFF.some((s) => s.ledger === l.id)
        ? add(l.id, C.payrollExpense, `Payroll expense (${cur})`, FLAGS.expense, 'system')
        : null,
    };
  }
  const merchants: Merchant[] = MERCHANTS.map((m) => ({
    ...m,
    payableId: add(m.ledger, C.merchantPayable, `${m.name} · payable`, FLAGS.payable, 'merchant'),
  }));
  const wallet = (b: BuyerSpec, ledger: number): Wallet => ({
    ledger,
    id: add(
      ledger,
      C.customerWallet,
      `${b.name} · wallet (${CURRENCY[ledger]})`,
      FLAGS.wallet,
      'buyer',
    ),
  });
  const buyers: Buyer[] = BUYERS.map((b) => {
    const wallets = [wallet(b, b.ledger)];
    if (b.second !== undefined) wallets.push(wallet(b, b.second));
    return { name: b.name, tz: b.tz, wallets, rate: 0.6 + rng() * 1.6 };
  });
  const churned = {
    name: CHURNED_BUYER.name,
    tz: CHURNED_BUYER.tz,
    wallet: wallet(CHURNED_BUYER, EUR),
  };
  return { books, buyers, merchants, churned, accounts };
}

// ---------------------------------------------------------------- flows

export interface FlowStats {
  attempted: number;
  rejected: number;
  rejectedCodes: Record<string, number>;
}

/**
 * The marketplace's money movements, each a real engine transfer or linked batch.
 * Shared by the seed and the live simulation.
 */
export class Marketplace {
  orderNo: number;
  readonly stats: FlowStats = { attempted: 0, rejected: 0, rejectedCodes: {} };

  constructor(
    readonly engine: LedgerEngine,
    readonly dir: Directory,
    readonly rng: () => number,
    readonly newId: () => string,
    orderStart = 104_000,
  ) {
    this.orderNo = orderStart;
  }

  private account(id: string): AccountRec {
    const a = this.engine.findAccount(id);
    if (!a) throw new Error(`demo account ${id} missing`);
    return a;
  }

  /** Spendable balance of a debits-must-not-exceed-credits account. */
  available(id: string): bigint {
    const a = this.engine.findAccount(id);
    if (!a) return 0n;
    return a.cP - a.dP - a.dp;
  }

  /** Cash that can still be paid out of a credits-must-not-exceed-debits account. */
  cashAvailable(id: string): bigint {
    const a = this.account(id);
    return a.dP - a.cP - a.cp;
  }

  private track(results: ItemResult[]): boolean {
    this.stats.attempted++;
    const failed = results.find(
      (r) => r.code !== 'created' && r.code !== 'exists' && r.code !== 'linked_event_failed',
    );
    if (!failed) return true;
    this.stats.rejected++;
    this.stats.rejectedCodes[failed.code] = (this.stats.rejectedCodes[failed.code] ?? 0) + 1;
    return false;
  }

  private one(t: TransferInput, now: number): ItemResult {
    const r = this.engine.submit(t, now);
    this.track([r]);
    return r;
  }

  private batch(ts: TransferInput[], now: number): ItemResult[] {
    const linked = ts.map((t, i) => ({ ...t, flags: { ...t.flags, linked: i < ts.length - 1 } }));
    const r = this.engine.submitBatch(linked, now);
    this.track(r);
    return r;
  }

  private t(p: Omit<TransferInputInit, 'id'>): TransferInput {
    return transferInput({ ...p, id: this.newId() });
  }

  nextOrder(): string {
    return `NW-${this.orderNo++}`;
  }

  capital(ledger: number, now: number): void {
    const b = this.dir.books[ledger]!;
    this.one(
      this.t({
        debitAccountId: b.cash,
        creditAccountId: b.capital,
        amount: major(ledger, CAPITAL[ledger] ?? 0),
        ledger,
        code: TRANSFER_CODES.capitalContribution,
        reference: `Seed capital ${CURRENCY[ledger]}`,
      }),
      now,
    );
  }

  /** Card top-up, captured immediately: processor clearing -> wallet. */
  topUp(wallet: Wallet, now: number, amount?: bigint): boolean {
    const value = amount ?? major(wallet.ledger, pick(this.rng, TOP_UPS[wallet.ledger]!));
    const r = this.one(
      this.t({
        debitAccountId: this.dir.books[wallet.ledger]!.clearing,
        creditAccountId: wallet.id,
        amount: value,
        ledger: wallet.ledger,
        code: TRANSFER_CODES.cardTopUp,
        reference: `TOPUP-${Math.floor(this.rng() * 9e5 + 1e5)}`,
      }),
      now,
    );
    return r.code === 'created';
  }

  /**
   * A wallet purchase: wallet -> merchant payable, then the fee payable -> revenue, linked.
   * Cross-currency purchases go through the FX positions at the illustrative rate + markup.
   */
  purchase(wallet: Wallet, m: Merchant, now: number, price?: bigint): ItemResult[] {
    const value =
      price ?? shelfPrice(this.rng, m.ledger, m.min, m.max) * (this.rng() < 0.12 ? 2n : 1n);
    const ref = this.nextOrder();
    const fee = marketplaceFee(m.ledger, value);
    const legs: TransferInput[] = [];
    if (wallet.ledger === m.ledger) {
      legs.push(
        this.t({
          debitAccountId: wallet.id,
          creditAccountId: m.payableId,
          amount: value,
          ledger: m.ledger,
          code: TRANSFER_CODES.walletPurchase,
          reference: ref,
        }),
      );
    } else {
      const converted = convertMinor(value, m.ledger, wallet.ledger);
      const charged = (converted * (10_000n + FX_MARKUP_BPS) + 9_999n) / 10_000n;
      const fxRef = `${ref} FX ${CURRENCY[wallet.ledger]}>${CURRENCY[m.ledger]}`;
      legs.push(
        this.t({
          debitAccountId: wallet.id,
          creditAccountId: this.dir.books[wallet.ledger]!.fx,
          amount: charged,
          ledger: wallet.ledger,
          code: TRANSFER_CODES.walletPurchase,
          reference: fxRef,
        }),
        this.t({
          debitAccountId: this.dir.books[m.ledger]!.fx,
          creditAccountId: m.payableId,
          amount: value,
          ledger: m.ledger,
          code: TRANSFER_CODES.walletPurchase,
          reference: fxRef,
        }),
      );
    }
    legs.push(
      this.t({
        debitAccountId: m.payableId,
        creditAccountId: this.dir.books[m.ledger]!.fees,
        amount: fee,
        ledger: m.ledger,
        code: TRANSFER_CODES.marketplaceFee,
        reference: ref,
      }),
    );
    return this.batch(legs, now);
  }

  /** What a wallet purchase would cost the buyer in the wallet's currency (excluding nothing). */
  priceInWallet(wallet: Wallet, m: Merchant, price: bigint): bigint {
    if (wallet.ledger === m.ledger) return price;
    const converted = convertMinor(price, m.ledger, wallet.ledger);
    return (converted * (10_000n + FX_MARKUP_BPS) + 9_999n) / 10_000n;
  }

  randomPrice(m: Merchant): bigint {
    return shelfPrice(this.rng, m.ledger, m.min, m.max) * (this.rng() < 0.12 ? 2n : 1n);
  }

  /** Guest card checkout: a 7-day authorisation hold, clearing -> payable (pending). */
  cardCheckout(m: Merchant, now: number): string | null {
    const r = this.one(
      this.t({
        debitAccountId: this.dir.books[m.ledger]!.clearing,
        creditAccountId: m.payableId,
        amount: this.randomPrice(m),
        ledger: m.ledger,
        code: TRANSFER_CODES.cardCheckout,
        flags: { pending: true },
        timeoutSeconds: AUTH_HOLD_SECONDS,
        reference: `AUTH-${this.nextOrder()}`,
      }),
      now,
    );
    return r.code === 'created' ? r.id : null;
  }

  /** Capture (post) an authorisation, possibly partially, with the marketplace fee linked. */
  capture(authId: string, now: number, partial = false): boolean {
    const auth = this.engine.findTransfer(authId);
    if (!auth || auth.pendingStatus !== 'PENDING') return false;
    const amount = partial ? (auth.amount * BigInt(55 + Math.floor(this.rng() * 35))) / 100n : 0n;
    const captured = amount === 0n ? auth.amount : amount;
    const m = this.dir.merchants.find((x) => x.payableId === auth.creditAccountId);
    const r = this.batch(
      [
        this.t({
          pendingId: authId,
          amount,
          flags: { postPendingTransfer: true },
          reference: auth.reference?.replace('AUTH-', 'CAPTURE-') ?? null,
        }),
        this.t({
          debitAccountId: auth.creditAccountId,
          creditAccountId: this.dir.books[auth.ledger]!.fees,
          amount: marketplaceFee(auth.ledger, captured),
          ledger: auth.ledger,
          code: TRANSFER_CODES.marketplaceFee,
          reference: auth.reference?.replace('AUTH-', '') ?? (m ? m.short : null),
        }),
      ],
      now,
    );
    return r.every((x) => x.code === 'created');
  }

  voidAuth(authId: string, now: number): boolean {
    const auth = this.engine.findTransfer(authId);
    if (!auth || auth.pendingStatus !== 'PENDING') return false;
    const r = this.one(
      this.t({
        pendingId: authId,
        amount: 0n,
        flags: { voidPendingTransfer: true },
        reference: auth.reference?.replace('AUTH-', 'VOID-') ?? null,
      }),
      now,
    );
    return r.code === 'created';
  }

  /** Refund: payable -> refunds clearing -> wallet, linked. */
  refund(wallet: Wallet, m: Merchant, amount: bigint, order: string, now: number): boolean {
    const b = this.dir.books[m.ledger]!;
    const r = this.batch(
      [
        this.t({
          debitAccountId: m.payableId,
          creditAccountId: b.refunds,
          amount,
          ledger: m.ledger,
          code: TRANSFER_CODES.refund,
          reference: `RF-${order}`,
        }),
        this.t({
          debitAccountId: b.refunds,
          creditAccountId: wallet.id,
          amount,
          ledger: m.ledger,
          code: TRANSFER_CODES.refund,
          reference: `RF-${order}`,
        }),
      ],
      now,
    );
    return r.every((x) => x.code === 'created');
  }

  /** The processor claws back a captured card payment. */
  chargeback(
    capture: { ledger: number; amount: bigint; reference: string | null },
    now: number,
  ): boolean {
    const b = this.dir.books[capture.ledger]!;
    const r = this.one(
      this.t({
        debitAccountId: b.chargebacks,
        creditAccountId: b.clearing,
        amount: capture.amount,
        ledger: capture.ledger,
        code: TRANSFER_CODES.chargeback,
        reference: `CB-${(capture.reference ?? '').replace('CAPTURE-', '')}`.slice(0, 64),
      }),
      now,
    );
    return r.code === 'created';
  }

  /** Pays out a merchant's whole available payable balance to their bank. */
  payout(m: Merchant, now: number, dateTag: string): boolean {
    const amount = this.available(m.payableId);
    if (amount <= 0n) return false;
    this.ensureCash(m.ledger, amount, now);
    const r = this.one(
      this.t({
        debitAccountId: m.payableId,
        creditAccountId: this.dir.books[m.ledger]!.cash,
        amount,
        ledger: m.ledger,
        code: TRANSFER_CODES.merchantPayout,
        reference: `PAYOUT-${dateTag}-${m.short}`,
      }),
      now,
    );
    return r.code === 'created';
  }

  /** The processor settles the clearing account's posted net balance into operating cash. */
  settle(ledger: number, now: number, dateTag: string): boolean {
    const b = this.dir.books[ledger]!;
    const clearing = this.account(b.clearing);
    const net = clearing.dP - clearing.cP;
    if (net <= 0n) return false;
    const r = this.one(
      this.t({
        debitAccountId: b.cash,
        creditAccountId: b.clearing,
        amount: net,
        ledger,
        code: TRANSFER_CODES.processorSettlement,
        reference: `STL-${dateTag}-${CURRENCY[ledger]}`,
      }),
      now,
    );
    return r.code === 'created';
  }

  /** Treasury: converts USD cash into another ledger's cash through the FX positions. */
  rebalance(ledger: number, amount: bigint, now: number): boolean {
    if (ledger === USD || amount <= 0n) return false;
    const usd = convertMinor(amount, ledger, USD);
    const ref = `FX-${Math.floor(this.rng() * 9e4 + 1e4)} USD>${CURRENCY[ledger]}`;
    const r = this.batch(
      [
        this.t({
          debitAccountId: this.dir.books[USD]!.fx,
          creditAccountId: this.dir.books[USD]!.cash,
          amount: usd,
          ledger: USD,
          code: TRANSFER_CODES.treasuryRebalance,
          reference: ref,
        }),
        this.t({
          debitAccountId: this.dir.books[ledger]!.cash,
          creditAccountId: this.dir.books[ledger]!.fx,
          amount,
          ledger,
          code: TRANSFER_CODES.treasuryRebalance,
          reference: ref,
        }),
      ],
      now,
    );
    return r.every((x) => x.code === 'created');
  }

  /** Tops a non-USD cash account up to its floor (plus `need`) when it would run short. */
  ensureCash(ledger: number, need: bigint, now: number): void {
    if (ledger === USD) return;
    const floor = major(ledger, CASH_FLOOR[ledger] ?? 0);
    const have = this.cashAvailable(this.dir.books[ledger]!.cash);
    if (have - need >= floor) return;
    const raw = floor + need - have;
    // Round up to 1,000.00 (or ¥100,000).
    const step = 100_000n;
    this.rebalance(ledger, ((raw + step - 1n) / step) * step, now);
  }

  /** A buyer converts money between their own two wallets. */
  walletFx(from: Wallet, to: Wallet, amount: bigint, now: number): boolean {
    const converted = convertMinor(amount, from.ledger, to.ledger);
    const credited = (converted * (10_000n - FX_MARKUP_BPS)) / 10_000n;
    const ref = `FX-${Math.floor(this.rng() * 9e4 + 1e4)} ${CURRENCY[from.ledger]}>${CURRENCY[to.ledger]}`;
    const r = this.batch(
      [
        this.t({
          debitAccountId: from.id,
          creditAccountId: this.dir.books[from.ledger]!.fx,
          amount,
          ledger: from.ledger,
          code: TRANSFER_CODES.fxConversion,
          reference: ref,
        }),
        this.t({
          debitAccountId: this.dir.books[to.ledger]!.fx,
          creditAccountId: to.id,
          amount: credited,
          ledger: to.ledger,
          code: TRANSFER_CODES.fxConversion,
          reference: ref,
        }),
      ],
      now,
    );
    return r.every((x) => x.code === 'created');
  }

  payroll(
    staff: { name: string; ledger: number; monthly: number },
    now: number,
    period: string,
  ): boolean {
    const b = this.dir.books[staff.ledger]!;
    if (!b.payroll) return false;
    const amount = major(staff.ledger, staff.monthly);
    this.ensureCash(staff.ledger, amount, now);
    const r = this.one(
      this.t({
        debitAccountId: b.payroll,
        creditAccountId: b.cash,
        amount,
        ledger: staff.ledger,
        code: TRANSFER_CODES.payroll,
        reference: `Payroll ${period} · ${staff.name}`,
      }),
      now,
    );
    return r.code === 'created';
  }

  cashOut(wallet: Wallet, now: number): boolean {
    const amount = this.available(wallet.id);
    if (amount <= 0n) return false;
    const r = this.one(
      this.t({
        debitAccountId: wallet.id,
        creditAccountId: this.dir.books[wallet.ledger]!.cash,
        amount,
        ledger: wallet.ledger,
        code: TRANSFER_CODES.walletCashOut,
        reference: 'Wallet closed · cash-out to bank',
      }),
      now,
    );
    return r.code === 'created';
  }

  pickMerchant(homeLedger: number): Merchant {
    const local = this.rng() < 0.62;
    const pool = local
      ? this.dir.merchants.filter((m) => m.ledger === homeLedger)
      : this.dir.merchants;
    const list = pool.length > 0 ? pool : this.dir.merchants;
    const total = list.reduce((s, m) => s + m.weight, 0);
    let x = this.rng() * total;
    for (const m of list) {
      x -= m.weight;
      if (x <= 0) return m;
    }
    return list[list.length - 1]!;
  }
}

// ---------------------------------------------------------------- the seed

export const DEFAULT_SEED = 20_261_126;
export const SEED_DAYS = 30;

export interface SeedOptions {
  seed?: number;
  /** "Now" for the seed, in ms. History covers the 30 days before it. */
  anchor?: number;
}

export interface SeedResult {
  engine: LedgerEngine;
  directory: Directory;
  stats: FlowStats & { transfers: number; accounts: number; ms: number };
}

interface Intent {
  at: number;
  order: number;
  run: (at: number) => void;
}

/** Min-heap of intents by (at, order). */
class Agenda {
  private heap: Intent[] = [];
  private order = 0;

  push(at: number, run: (at: number) => void): void {
    const h = this.heap;
    h.push({ at, order: this.order++, run });
    let i = h.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (less(h[p]!, h[i]!)) break;
      [h[p], h[i]] = [h[i]!, h[p]!];
      i = p;
    }
  }

  pop(): Intent | undefined {
    const h = this.heap;
    const top = h[0];
    const last = h.pop();
    if (h.length > 0 && last) {
      h[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < h.length && less(h[l]!, h[m]!)) m = l;
        if (r < h.length && less(h[r]!, h[m]!)) m = r;
        if (m === i) break;
        [h[m], h[i]] = [h[i]!, h[m]!];
        i = m;
      }
    }
    return top;
  }
}

function less(a: Intent, b: Intent): boolean {
  return a.at < b.at || (a.at === b.at && a.order < b.order);
}

/** UTC midnight of the day containing `ms`. */
const dayStart = (ms: number): number => Math.floor(ms / DAY) * DAY;
/** Mon-Fri, and no later weekday in the same calendar month. */
function isLastBusinessDay(day: number): boolean {
  const weekday = new Date(day).getUTCDay();
  if (weekday === 0 || weekday === 6) return false;
  const month = new Date(day).getUTCMonth();
  for (let k = 1; k <= 3; k++) {
    const next = new Date(day + k * DAY);
    if (next.getUTCMonth() !== month) return true;
    if (next.getUTCDay() >= 1 && next.getUTCDay() <= 5) return false;
  }
  return false;
}

const dateTag = (ms: number): string => new Date(ms).toISOString().slice(0, 10).replace(/-/g, '');

/** A local time-of-day (minutes) for consumer activity: daytime with lunch and evening peaks. */
function consumerMinute(rng: () => number): number {
  const r = rng();
  const hour =
    r < 0.18
      ? between(rng, 7, 11)
      : r < 0.42
        ? between(rng, 11.5, 14)
        : r < 0.62
          ? between(rng, 14, 18)
          : r < 0.95
            ? between(rng, 18, 22.5)
            : between(rng, 22.5, 24);
  return Math.floor(hour * 60);
}

/** Absolute ms for a local wall-clock minute on the calendar day starting at `day` (UTC midnight). */
const localTime = (day: number, tz: number, minute: number): number =>
  day - tz * MIN + minute * MIN;

/** Builds the engine and replays ~30 days of marketplace history. Deterministic for (seed, anchor). */
export function seedDemo(opts: SeedOptions = {}): SeedResult {
  const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const seed = opts.seed ?? DEFAULT_SEED;
  const anchor = opts.anchor ?? Date.now();
  const rng = mulberry32(seed);
  const idRng = mulberry32(seed ^ 0x1d5eed);
  const newId = () => uuidFrom(idRng);
  const engine = new LedgerEngine({ ledgers: DEMO_LEDGERS, uuid: newId });
  const dir = buildDirectory(seed);
  const market = new Marketplace(engine, dir, rng, newId);
  const agenda = new Agenda();
  const start = dayStart(anchor) - SEED_DAYS * DAY;
  const byId = new Map(dir.accounts.map((a) => [a.id, a]));
  const createAccount = (id: string, at: number) => {
    const a = byId.get(id)!;
    engine.createAccount(
      { id: a.id, ledger: a.ledger, code: a.code, name: a.name, flags: a.flags },
      at,
    );
  };

  // Day 0: books open, capital paid in, merchants onboard.
  const open = localTime(start, HQ_TZ, 8 * 60);
  let step = 0;
  for (const a of dir.accounts) {
    if (a.kind === 'system') agenda.push(open + ++step * 1000, (at) => createAccount(a.id, at));
  }
  for (const l of DEMO_LEDGERS) agenda.push(open + ++step * 1000, (at) => market.capital(l.id, at));
  dir.merchants.forEach((m, i) => {
    agenda.push(
      localTime(start + (1 + (i % 2)) * DAY, m.tz, 10 * 60 + Math.floor(rng() * 360)),
      (at) => createAccount(m.payableId, at),
    );
  });

  // Buyers join over the first three weeks (most early), top up, then shop.
  const captures: { ledger: number; amount: bigint; reference: string | null }[] = [];
  const firstShopDay = 4;
  for (const b of dir.buyers) {
    const joinDay = Math.min(SEED_DAYS - 2, 1 + Math.floor(Math.pow(rng(), 2.2) * 20));
    const joinAt = localTime(start + joinDay * DAY, b.tz, consumerMinute(rng));
    b.wallets.forEach((w, i) => agenda.push(joinAt + i * 45_000, (at) => createAccount(w.id, at)));
    agenda.push(joinAt + 120_000, (at) => market.topUp(b.wallets[0]!, at));
    for (let d = Math.max(joinDay, firstShopDay); d < SEED_DAYS + 1; d++) {
      // Poisson-ish: up to 4 purchases a day.
      let k = 0;
      for (let p = rng(); p < b.rate / 4 && k < 4; p = rng()) k++;
      for (let j = 0; j < k; j++) {
        const at = localTime(start + d * DAY, b.tz, consumerMinute(rng));
        if (at <= joinAt + 10 * MIN) continue;
        agenda.push(at, (now) => shop(b, now, false));
      }
    }
    // Occasional conversion between a buyer's own wallets.
    if (b.wallets.length > 1) {
      agenda.push(
        localTime(start + Math.min(SEED_DAYS - 1, joinDay + 4) * DAY, b.tz, 12 * 60),
        (at) => {
          const [home, other] = [b.wallets[0]!, b.wallets[1]!];
          const amt = market.available(home.id) / 3n;
          if (amt > 0n) market.walletFx(home, other, amt, at);
        },
      );
    }
  }

  function shop(b: Buyer, now: number, retried: boolean): void {
    const wallet = b.wallets.length > 1 && rng() < 0.3 ? b.wallets[1]! : b.wallets[0]!;
    const m = market.pickMerchant(wallet.ledger);
    const price = market.randomPrice(m);
    const cost = market.priceInWallet(wallet, m, price);
    if (!retried && market.available(wallet.id) < cost) {
      // Most buyers top up first and come back a few minutes later.
      if (rng() < 0.93) {
        let topUp = major(wallet.ledger, pick(rng, TOP_UPS[wallet.ledger]!));
        while (topUp < cost) topUp *= 2n;
        market.topUp(wallet, now, topUp);
      }
      agenda.push(now + Math.floor(between(rng, 2, 9) * MIN), (at) => shop(b, at, true));
      return;
    }
    const order = `NW-${market.orderNo}`;
    const r = market.purchase(wallet, m, now, price);
    if (r.every((x) => x.code === 'created') && wallet.ledger === m.ledger && rng() < 0.05) {
      agenda.push(now + Math.floor(between(rng, 0.5, 9) * DAY), (at) =>
        market.refund(wallet, m, price, order, at),
      );
    }
  }

  // Guest card checkouts: authorisation holds that are captured, voided or left to expire.
  for (let d = 3; d <= SEED_DAYS; d++) {
    const n = 3 + Math.floor(rng() * 5);
    for (let j = 0; j < n; j++) {
      const m = pick(rng, dir.merchants);
      const at = localTime(start + d * DAY, m.tz, consumerMinute(rng));
      agenda.push(at, (now) => {
        const authId = market.cardCheckout(m, now);
        if (!authId) return;
        const fate = rng();
        if (fate < 0.8) {
          const partial = rng() < 0.07;
          agenda.push(now + Math.floor(between(rng, 2, 60) * 60 * MIN), (t) => {
            if (market.capture(authId, t, partial)) {
              const post = engine.allTransfers()[engine.allTransfers().length - 2];
              if (post)
                captures.push({
                  ledger: post.ledger,
                  amount: post.amount,
                  reference: post.reference,
                });
            }
          });
        } else if (fate < 0.9) {
          agenda.push(now + Math.floor(between(rng, 0.5, 30) * 60 * MIN), (t) =>
            market.voidAuth(authId, t),
          );
        }
        // else: the merchant never ships; the hold expires after 7 days.
      });
    }
  }

  // Back office: daily settlement, weekly treasury + payouts, chargebacks, month-end payroll.
  for (let d = 1; d <= SEED_DAYS; d++) {
    const day = start + d * DAY;
    const weekday = new Date(day).getUTCDay();
    if (weekday >= 1 && weekday <= 5) {
      const at = localTime(day, HQ_TZ, 6 * 60 + 15);
      DEMO_LEDGERS.forEach((l, i) =>
        agenda.push(at + i * 1000, (t) => market.settle(l.id, t, dateTag(t))),
      );
    }
    if (weekday === 5) {
      const at = localTime(day, HQ_TZ, 15 * 60);
      dir.merchants.forEach((m, i) =>
        agenda.push(at + i * 7000, (t) => market.payout(m, t, dateTag(t))),
      );
    }
    // Thursdays: treasury buys a little of each foreign currency with USD.
    if (weekday === 4) {
      const at = localTime(day, HQ_TZ, 10 * 60 + 30);
      for (const [i, [ledger, amount]] of TREASURY_WEEKLY.entries()) {
        agenda.push(at + i * 60_000, (t) => market.rebalance(ledger, major(ledger, amount), t));
      }
    }
    // Last business day of the month: payroll.
    if (isLastBusinessDay(day)) {
      const period = new Date(day).toISOString().slice(0, 7);
      const at = localTime(day, HQ_TZ, 14 * 60);
      STAFF.forEach((s, i) => agenda.push(at + i * 3000, (t) => market.payroll(s, t, period)));
    }
  }
  for (const d of [9, 16, 22, 27]) {
    agenda.push(localTime(start + d * DAY, HQ_TZ, 11 * 60 + Math.floor(rng() * 120)), (at) => {
      const c = captures.length > 0 ? captures[Math.floor(rng() * captures.length)] : undefined;
      if (c) market.chargeback(c, at);
    });
  }

  // Two deliberate over-budget attempts (rejected with exceeds_credits; nothing is stored).
  for (const d of [12, 24]) {
    const pref = dir.buyers[(d * 7) % dir.buyers.length]!;
    agenda.push(localTime(start + d * DAY, pref.tz, 20 * 60 + 30), (at) => {
      const b = [pref, ...dir.buyers].find((x) => engine.findAccount(x.wallets[0]!.id));
      if (!b) return;
      const w = b.wallets[0]!;
      const m = market.pickMerchant(w.ledger);
      // A basket worth more than the wallet holds (in the wallet's currency).
      const over = market.available(w.id) + major(w.ledger, 50);
      market.purchase(
        w,
        m,
        at,
        w.ledger === m.ledger ? over : convertMinor(over, w.ledger, m.ledger) + 1n,
      );
    });
  }

  // The churned buyer: joins, shops a little, cashes out, and the wallet is closed.
  const ch = dir.churned;
  const chJoin = localTime(start + 2 * DAY, ch.tz, 19 * 60 + 12);
  agenda.push(chJoin, (at) => createAccount(ch.wallet.id, at));
  agenda.push(chJoin + 90_000, (at) => market.topUp(ch.wallet, at, major(EUR, 60)));
  for (const d of [4, 7, 11]) {
    agenda.push(localTime(start + d * DAY, ch.tz, 20 * 60), (at) => {
      const m = dir.merchants.find((x) => x.short === 'EWC')!;
      market.purchase(ch.wallet, m, at);
    });
  }
  agenda.push(localTime(start + 18 * DAY, ch.tz, 9 * 60 + 40), (at) => {
    market.cashOut(ch.wallet, at);
    engine.closeAccount(ch.wallet.id);
  });

  // Run the month in time order; the expiry job runs before every step.
  for (let it = agenda.pop(); it; it = agenda.pop()) {
    if (it.at > anchor) continue;
    engine.expireDue(it.at);
    it.run(it.at);
  }
  engine.expireDue(anchor);

  const ended = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    engine,
    directory: dir,
    stats: {
      ...market.stats,
      transfers: engine.allTransfers().length,
      accounts: engine.allAccounts().length,
      ms: ended - started,
    },
  };
}
