import { inflight } from '../inflight';
import { DEMO_MODE, demoFetch } from '../demo';
import { ApiProblem } from './problem';
import type {
  Account,
  AccountCreate,
  ActivityItem,
  BatchItemResult,
  BalanceSnapshot,
  Ledger,
  Page,
  PendingStatus,
  Reconciliation,
  Transfer,
  TransferCreate,
  Written,
} from './models';

/** Every REST endpoint lives under this path; Next.js proxies it to the backend. */
export const API_BASE = '/api/v1';
export const ACTIVITY_STREAM_URL = `${API_BASE}/activity/stream`;

export interface PageQuery {
  limit?: number;
  cursor?: string | null;
}

export interface TransferListQuery extends PageQuery {
  pendingStatus?: PendingStatus;
}

type Query = Record<string, string | number | null | undefined>;

/** Builds a query string, dropping undefined, null and empty values. */
export function toQuery(query: Query): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  }
  const s = params.toString();
  return s ? `?${s}` : '';
}

const ACCEPT = 'application/json, application/problem+json';

async function readBody(res: Response): Promise<unknown> {
  const text = await res.text();
  if (text === '') return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * One request. Resolves with the parsed body and status; every failure is an ApiProblem.
 * Counted in lib/inflight while it runs (drives the WAIT mode in the header).
 */
async function request<T>(
  path: string,
  init: { method?: 'GET' | 'POST'; body?: unknown; signal?: AbortSignal } = {},
): Promise<{ status: number; body: T }> {
  inflight.begin();
  try {
    let res: Response;
    try {
      res = await (DEMO_MODE ? demoFetch : fetch)(`${API_BASE}${path}`, {
        method: init.method ?? 'GET',
        headers:
          init.body === undefined
            ? { Accept: ACCEPT }
            : { Accept: ACCEPT, 'Content-Type': 'application/json' },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: init.signal,
      });
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') throw e;
      throw ApiProblem.network();
    }
    const body = await readBody(res);
    if (!res.ok) throw ApiProblem.fromResponse(res.status, body);
    return { status: res.status, body: body as T };
  } finally {
    inflight.end();
  }
}

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  return (await request<T>(path, { signal })).body;
}

/** 201 = created, 200 = idempotent replay of an identical request. */
async function write<T>(path: string, body: unknown): Promise<Written<T>> {
  const res = await request<T>(path, { method: 'POST', body });
  return { value: res.body, replay: res.status === 200 };
}

const enc = encodeURIComponent;

export const api = {
  ledgers: (signal?: AbortSignal) => get<Ledger[]>('/ledgers', signal),

  accounts: (q: PageQuery = {}, signal?: AbortSignal) =>
    get<Page<Account>>(`/accounts${toQuery({ limit: q.limit, cursor: q.cursor })}`, signal),

  /** Follows nextCursor to the end. Fills the transfer form's account pickers. */
  async allAccounts(pageSize = 200, signal?: AbortSignal): Promise<Account[]> {
    const all: Account[] = [];
    let cursor: string | null = null;
    do {
      const page: Page<Account> = await api.accounts({ limit: pageSize, cursor }, signal);
      all.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor);
    return all;
  },

  account: (id: string, signal?: AbortSignal) => get<Account>(`/accounts/${enc(id)}`, signal),

  createAccount: (body: AccountCreate) => write<Account>('/accounts', body),

  accountTransfers: (id: string, q: PageQuery = {}, signal?: AbortSignal) =>
    get<Page<Transfer>>(
      `/accounts/${enc(id)}/transfers${toQuery({ limit: q.limit, cursor: q.cursor })}`,
      signal,
    ),

  accountBalances: (id: string, q: PageQuery = {}, signal?: AbortSignal) =>
    get<Page<BalanceSnapshot>>(
      `/accounts/${enc(id)}/balances${toQuery({ limit: q.limit, cursor: q.cursor })}`,
      signal,
    ),

  createTransfer: (body: TransferCreate) => write<Transfer>('/transfers', body),

  /** `POST /transfers/batch` with 1–100 transfers: always 200, one result per item. */
  async createTransferBatch(transfers: TransferCreate[]): Promise<BatchItemResult[]> {
    const { status, body } = await request<{ results?: unknown }>('/transfers/batch', {
      method: 'POST',
      body: { transfers },
    });
    if (!Array.isArray(body?.results)) {
      throw new ApiProblem({ status, code: 'unknown_error', detail: null });
    }
    return body.results as BatchItemResult[];
  },

  transfer: (id: string, signal?: AbortSignal) => get<Transfer>(`/transfers/${enc(id)}`, signal),

  transfers: (q: TransferListQuery = {}, signal?: AbortSignal) =>
    get<Page<Transfer>>(
      `/transfers${toQuery({ pendingStatus: q.pendingStatus, limit: q.limit, cursor: q.cursor })}`,
      signal,
    ),

  reconciliation: (signal?: AbortSignal) => get<Reconciliation>('/reconciliation', signal),

  /** Newest first. */
  activity: (limit?: number, signal?: AbortSignal) =>
    get<ActivityItem[]>(`/activity${toQuery({ limit })}`, signal),
};

export type Api = typeof api;
