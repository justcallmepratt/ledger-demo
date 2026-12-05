import type { Account, Ledger, Transfer } from '@/lib/api/models';

export const USD: Ledger = { id: 840, currency: 'USD', assetScale: 2 };

/** Deterministic UUIDs: 00000000-0000-4000-8000-000000000001, ...002, ... */
export function sequentialUuids(): () => string {
  let n = 0;
  return () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
}

export function account(over: Partial<Account> = {}): Account {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    ledger: 840,
    code: 1,
    name: 'Alice wallet',
    flags: {
      debitsMustNotExceedCredits: false,
      creditsMustNotExceedDebits: false,
      history: false,
      closed: false,
    },
    debitsPending: '0',
    debitsPosted: '0',
    creditsPending: '0',
    creditsPosted: '0',
    createdAt: '2026-11-26T08:00:00Z',
    ...over,
  };
}

export function transfer(over: Partial<Transfer> = {}): Transfer {
  return {
    id: '33333333-3333-4333-8333-333333333333',
    debitAccountId: '11111111-1111-4111-8111-111111111111',
    creditAccountId: '22222222-2222-4222-8222-222222222222',
    amount: '1050',
    ledger: 840,
    code: 1,
    flags: {
      linked: false,
      pending: false,
      postPendingTransfer: false,
      voidPendingTransfer: false,
    },
    pendingId: null,
    timeoutSeconds: 0,
    reference: null,
    seq: '1',
    timestamp: '2026-11-26T08:05:00Z',
    pendingStatus: null,
    expiresAt: null,
    ...over,
  };
}

export function problemBody(code: string, status: number, extra: object = {}): object {
  return { type: 'about:blank', title: code, status, code, ...extra };
}

export interface MockReply {
  status?: number;
  body?: unknown;
}

export interface RecordedCall {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: Headers;
  body: unknown;
}

type Route = MockReply | ((call: RecordedCall) => MockReply | Promise<MockReply>);

/**
 * Stubs global fetch. Routes are keyed "METHOD /path" (no query string), for example
 * "GET /api/v1/ledgers". A route may be a reply or a function of the call. An unknown
 * route answers 404 with a problem body so a test sees it as an ApiProblem.
 */
export function mockFetch(routes: Record<string, Route> = {}): {
  calls: RecordedCall[];
  set: (key: string, route: Route) => void;
} {
  const table = new Map(Object.entries(routes));
  const calls: RecordedCall[] = [];
  vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
    const url = new URL(input, 'http://localhost');
    const method = (init.method ?? 'GET').toUpperCase();
    const call: RecordedCall = {
      method,
      path: url.pathname,
      query: url.searchParams,
      headers: new Headers(init.headers),
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    const route = table.get(`${method} ${url.pathname}`);
    const reply: MockReply = route
      ? typeof route === 'function'
        ? await route(call)
        : route
      : { status: 404, body: problemBody('not_mocked', 404) };
    const status = reply.status ?? 200;
    const text = reply.body === undefined ? '' : JSON.stringify(reply.body);
    return new Response(status === 204 ? null : text, {
      status,
      headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json' },
    });
  });
  return { calls, set: (key, route) => table.set(key, route) };
}
