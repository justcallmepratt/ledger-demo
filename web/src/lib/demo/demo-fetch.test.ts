import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Account, ActivityItem, Page, Transfer } from '../api/models';
import { ActivityFeed } from '../activity-feed';
import { DemoEventSource, demoEventSourceFactory } from './demo-event-source';
import { demoFetch, setPassthroughFetch } from './demo-fetch';
import {
  configureDemo,
  flushPersist,
  resetDemo,
  runtime,
  simulateStep,
  STORAGE_KEY,
} from './runtime';
import { mulberry32, uuidFrom } from './seed';

const NOW = Date.parse('2026-12-04T15:30:00Z');
const rng = mulberry32(3);
const uid = () => uuidFrom(rng);
const API = '/api/v1';

async function call(
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const res = await demoFetch(`${API}${path}`, {
    method,
    headers: body === undefined ? headers : { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  const text = await res.text();
  return {
    res,
    status: res.status,
    json: text ? (JSON.parse(text) as Record<string, unknown>) : null,
  };
}

const get = (path: string) => call('GET', path);
const post = (path: string, body: unknown) => call('POST', path, body);

async function newAccount(flags: Record<string, boolean> = {}, ledger = 840): Promise<Account> {
  const r = await post('/accounts', { id: uid(), ledger, code: 1, name: 'Test account', flags });
  expect(r.status).toBe(201);
  return r.json as unknown as Account;
}

beforeEach(() => {
  configureDemo({ latency: [0, 0], simulate: false, now: () => NOW });
  localStorage.clear();
  resetDemo();
});

afterEach(() => {
  resetDemo();
  configureDemo({
    latency: [40, 120],
    simulate: true,
    now: () => Date.now(),
    simulationInterval: [2000, 5000],
  });
});

describe('demoFetch routing', () => {
  it('serves the ledgers, ordered by id', async () => {
    const r = await get('/ledgers');
    expect(r.status).toBe(200);
    expect(r.res.headers.get('content-type')).toBe('application/json');
    expect((r.json as unknown as { id: number }[]).map((l) => l.id)).toEqual([
      356, 392, 826, 840, 978,
    ]);
  });

  it('passes non-API URLs through to the real fetch', async () => {
    const real = vi.fn(async () => new Response('ok'));
    setPassthroughFetch(real as unknown as typeof fetch);
    const res = await demoFetch('https://example.invalid/fonts/a.woff2');
    expect(await res.text()).toBe('ok');
    expect(real).toHaveBeenCalledWith('https://example.invalid/fonts/a.woff2', undefined);
    setPassthroughFetch(globalThis.fetch);
  });

  it('answers unknown paths with 404 and wrong methods with 405 problems', async () => {
    const nf = await get('/nope');
    expect(nf.status).toBe(404);
    expect(nf.res.headers.get('content-type')).toBe('application/problem+json');
    expect(nf.json).toMatchObject({
      code: 'not_found',
      status: 404,
      type: 'urn:ledger-core:problem:not_found',
    });
    const na = await call('DELETE', '/accounts');
    expect(na.status).toBe(405);
    expect(na.json?.['code']).toBe('method_not_allowed');
    expect(na.res.headers.get('allow')).toBe('GET, POST');
  });

  it('honours an aborted signal', async () => {
    configureDemo({ latency: [30, 30] });
    const ctrl = new AbortController();
    const p = demoFetch(`${API}/ledgers`, { signal: ctrl.signal });
    ctrl.abort();
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('accepts a Request object', async () => {
    const res = await demoFetch(new Request(`http://localhost:3000${API}/ledgers`));
    expect(res.status).toBe(200);
  });
});

describe('accounts', () => {
  it('pages the seeded accounts newest first and follows cursors to the end', async () => {
    const first = await get('/accounts?limit=40');
    const page = first.json as unknown as Page<Account>;
    expect(page.items).toHaveLength(40);
    expect(page.nextCursor).toEqual(expect.any(String));
    const all: Account[] = [...page.items];
    let cursor = page.nextCursor;
    while (cursor) {
      const next = (await get(`/accounts?limit=40&cursor=${encodeURIComponent(cursor)}`))
        .json as unknown as Page<Account>;
      all.push(...next.items);
      cursor = next.nextCursor;
    }
    expect(new Set(all.map((a) => a.id)).size).toBe(all.length);
    expect(all.length).toBeGreaterThan(80);
    const times = all.map((a) => Date.parse(a.createdAt));
    expect([...times].sort((a, b) => b - a)).toEqual(times);
  });

  it('validates limit and cursor', async () => {
    const zero = await get('/accounts?limit=0');
    expect(zero.status).toBe(400);
    expect(zero.json).toMatchObject({
      code: 'invalid_request',
      errors: [{ field: 'limit', message: 'must be between 1 and 200' }],
    });
    const text = await get('/accounts?limit=abc');
    expect(text.json).toMatchObject({ code: 'invalid_request', errors: [{ field: 'limit' }] });
    const cursor = await get('/accounts?cursor=%25%25');
    expect(cursor.json).toMatchObject({ code: 'invalid_request', errors: [{ field: 'cursor' }] });
  });

  it('creates idempotently: 201, then 200, then 409', async () => {
    const body = {
      id: uid(),
      ledger: 978,
      code: 2010,
      name: 'Nadia wallet',
      flags: { debitsMustNotExceedCredits: true, history: true },
    };
    const created = await post('/accounts', body);
    expect(created.status).toBe(201);
    expect(created.res.headers.get('location')).toBe(`${API}/accounts/${body.id}`);
    expect(created.json).toMatchObject({
      ...body,
      debitsPosted: '0',
      creditsPosted: '0',
      flags: { ...body.flags, closed: false, creditsMustNotExceedDebits: false },
    });
    expect((await post('/accounts', body)).status).toBe(200);
    const conflict = await post('/accounts', { ...body, name: 'Other' });
    expect(conflict.status).toBe(409);
    expect(conflict.json).toMatchObject({
      code: 'exists_with_different_fields',
      detail: expect.stringContaining('name'),
    });
    const fetched = await get(`/accounts/${body.id}`);
    expect(fetched.json?.['name']).toBe('Nadia wallet');
    const activity = (await get('/activity?limit=1')).json as unknown as ActivityItem[];
    expect(activity[0]).toMatchObject({
      type: 'account.created',
      accountId: body.id,
      summary: 'Account created: Nadia wallet',
    });
  });

  it('rejects invalid bodies like the backend', async () => {
    const missing = await post('/accounts', { id: uid(), ledger: 840, code: 0, name: '  ' });
    expect(missing.status).toBe(400);
    expect(missing.json?.['errors']).toEqual(
      expect.arrayContaining([
        { field: 'code', message: 'must be greater than or equal to 1' },
        { field: 'name', message: 'must not be blank' },
      ]),
    );
    const closed = await post('/accounts', {
      id: uid(),
      ledger: 840,
      code: 1,
      name: 'x',
      flags: { closed: true },
    });
    expect(closed.json).toMatchObject({
      code: 'invalid_request',
      errors: [{ field: 'flags.closed' }],
    });
    const ledger = await post('/accounts', { id: uid(), ledger: 999, code: 1, name: 'x' });
    expect(ledger).toMatchObject({ status: 422, json: { code: 'ledger_not_found' } });
    const media = await call('POST', '/accounts', JSON.stringify({}), {
      'Content-Type': 'text/plain',
    });
    expect(media.status).toBe(415);
    const broken = await post('/accounts', '{"id":');
    expect(broken.json).toMatchObject({
      status: 400,
      code: 'invalid_request',
      detail: 'Malformed or unreadable JSON request body',
    });
  });

  it('serves 400 for a malformed id, 404 for an unknown one, 422 for history off', async () => {
    expect((await get('/accounts/not-a-uuid')).json).toMatchObject({
      status: 400,
      errors: [{ field: 'id' }],
    });
    expect((await get(`/accounts/${uid()}`)).json).toMatchObject({
      status: 404,
      code: 'account_not_found',
    });
    const plain = await newAccount();
    expect((await get(`/accounts/${plain.id}/balances`)).json).toMatchObject({
      status: 422,
      code: 'history_not_enabled',
    });
    expect((await get(`/accounts/${plain.id}/transfers`)).json).toEqual({
      items: [],
      nextCursor: null,
    });
  });
});

describe('transfers', () => {
  it('creates (201), replays (200), conflicts (409) and rejects with the documented status', async () => {
    const a = await newAccount({ history: true });
    const b = await newAccount({ debitsMustNotExceedCredits: true });
    const body = {
      id: uid(),
      debitAccountId: a.id,
      creditAccountId: b.id,
      amount: '1050',
      ledger: 840,
      code: 1,
      reference: 'INV-7',
    };
    const created = await post('/transfers', body);
    expect(created.status).toBe(201);
    expect(created.json).toMatchObject({
      ...body,
      seq: expect.stringMatching(/^\d+$/),
      pendingStatus: null,
      expiresAt: null,
      timeoutSeconds: 0,
    });
    expect((await post('/transfers', body)).status).toBe(200);
    const conflict = await post('/transfers', { ...body, amount: '1' });
    expect(conflict).toMatchObject({
      status: 409,
      json: { code: 'exists_with_different_fields', detail: expect.stringContaining('amount') },
    });
    const over = await post('/transfers', {
      ...body,
      id: uid(),
      debitAccountId: b.id,
      creditAccountId: a.id,
      amount: '1051',
    });
    expect(over).toMatchObject({
      status: 422,
      json: { code: 'exceeds_credits', title: 'Unprocessable Entity' },
    });
    const linked = await post('/transfers', { ...body, id: uid(), flags: { linked: true } });
    expect(linked).toMatchObject({ status: 400, json: { code: 'linked_not_allowed' } });
    const missing = await post('/transfers', { ...body, id: uid(), debitAccountId: uid() });
    expect(missing).toMatchObject({ status: 404, json: { code: 'debit_account_not_found' } });
    const balances = (await get(`/accounts/${a.id}/balances`)).json as unknown as Page<{
      debitsPosted: string;
    }>;
    expect(balances.items[0]?.debitsPosted).toBe('1050');
  });

  it('validates amounts and required fields', async () => {
    const a = await newAccount();
    const base = { id: uid(), debitAccountId: a.id, creditAccountId: uid(), ledger: 840, code: 1 };
    expect((await post('/transfers', { ...base, amount: '10.50' })).json).toMatchObject({
      status: 400,
      errors: [{ field: 'amount', message: 'must be a non-negative integer string' }],
    });
    expect(
      (await post('/transfers', { ...base, amount: '9223372036854775808' })).json,
    ).toMatchObject({
      errors: [{ field: 'amount', message: 'must fit in a signed 64-bit integer' }],
    });
    const noLedger = await post('/transfers', { ...base, amount: '5', ledger: undefined });
    expect(noLedger.json).toMatchObject({ errors: [{ field: 'ledger' }] });
    expect((await post('/transfers', { ...base, amount: '0' })).json).toMatchObject({
      status: 404,
      code: 'credit_account_not_found',
    });
  });

  it('runs a two-phase flow over HTTP and lists by pending status', async () => {
    const a = await newAccount();
    const b = await newAccount();
    const pid = uid();
    const pending = await post('/transfers', {
      id: pid,
      debitAccountId: a.id,
      creditAccountId: b.id,
      amount: '900',
      ledger: 840,
      code: 3,
      flags: { pending: true },
      timeoutSeconds: 3600,
    });
    expect(pending.json).toMatchObject({
      pendingStatus: 'PENDING',
      expiresAt: new Date(NOW + 3_600_000).toISOString(),
    });
    const listed = (await get('/transfers?pendingStatus=PENDING&limit=200'))
      .json as unknown as Page<Transfer>;
    expect(listed.items.some((t) => t.id === pid)).toBe(true);
    expect(listed.items.every((t) => t.pendingStatus === 'PENDING')).toBe(true);
    const posted = await post('/transfers', {
      id: uid(),
      pendingId: pid,
      amount: '0',
      flags: { postPendingTransfer: true },
    });
    expect(posted).toMatchObject({
      status: 201,
      json: { amount: '900', code: 3, ledger: 840, pendingId: pid },
    });
    expect((await get(`/transfers/${pid}`)).json).toMatchObject({ pendingStatus: 'POSTED' });
    expect(
      (
        await post('/transfers', {
          id: uid(),
          pendingId: pid,
          amount: '0',
          flags: { voidPendingTransfer: true },
        })
      ).json,
    ).toMatchObject({
      status: 422,
      code: 'pending_transfer_already_posted',
    });
    expect((await get('/transfers?pendingStatus=nope')).status).toBe(400);
    expect((await get(`/transfers/${uid()}`)).json).toMatchObject({
      status: 404,
      code: 'transfer_not_found',
    });
  });

  it('expires pending transfers lazily as time passes', async () => {
    const a = await newAccount();
    const b = await newAccount();
    const pid = uid();
    await post('/transfers', {
      id: pid,
      debitAccountId: a.id,
      creditAccountId: b.id,
      amount: '5',
      ledger: 840,
      code: 1,
      flags: { pending: true },
      timeoutSeconds: 60,
    });
    configureDemo({ now: () => NOW + 61_000 });
    expect((await get(`/transfers/${pid}`)).json).toMatchObject({ pendingStatus: 'EXPIRED' });
    expect((await get(`/accounts/${a.id}`)).json).toMatchObject({ debitsPending: '0' });
    const activity = (await get('/activity?limit=1')).json as unknown as ActivityItem[];
    expect(activity[0]).toMatchObject({ type: 'transfer.expired', transferId: pid, amount: '5' });
  });

  it('applies batches: linked chains are atomic, results always 200', async () => {
    const a = await newAccount();
    const w = await newAccount({ debitsMustNotExceedCredits: true });
    const t = (extra: object) => ({
      id: uid(),
      debitAccountId: a.id,
      creditAccountId: w.id,
      amount: '10',
      ledger: 840,
      code: 1,
      ...extra,
    });
    const r = await post('/transfers/batch', {
      transfers: [
        t({ flags: { linked: true } }),
        t({ debitAccountId: w.id, creditAccountId: a.id, amount: '11' }),
        t({}),
      ],
    });
    expect(r.status).toBe(200);
    const results = (r.json as { results: { code: string; index: number; transfer: unknown }[] })
      .results;
    expect(results.map((x) => x.code)).toEqual([
      'linked_event_failed',
      'exceeds_credits',
      'created',
    ]);
    expect(results[2]?.transfer).toMatchObject({ amount: '10' });
    const bad = await post('/transfers/batch', { transfers: [t({}), t({ amount: 'x' })] });
    expect(bad.json).toMatchObject({ status: 400, errors: [{ field: 'transfers[1].amount' }] });
    expect((await post('/transfers/batch', { transfers: [] })).json).toMatchObject({
      errors: [{ field: 'transfers' }],
    });
    const open = await post('/transfers/batch', { transfers: [t({ flags: { linked: true } })] });
    expect((open.json as { results: { code: string }[] }).results[0]?.code).toBe(
      'linked_event_chain_open',
    );
  });
});

describe('reconciliation, activity and the stream', () => {
  it('reports balanced books for the seeded data', async () => {
    const r = await get('/reconciliation');
    expect(r.json).toMatchObject({
      balanced: true,
      accountMismatches: [],
      checkedAt: new Date(NOW).toISOString(),
    });
    expect((r.json?.['ledgers'] as unknown[]).length).toBe(5);
  });

  it('returns recent activity newest first as a bare array', async () => {
    const r = await get('/activity?limit=20');
    const items = r.json as unknown as ActivityItem[];
    expect(items).toHaveLength(20);
    const times = items.map((i) => Date.parse(i.occurredAt));
    expect([...times].sort((x, y) => y - x)).toEqual(times);
    expect((await get('/activity?limit=500')).status).toBe(400);
  });

  it('streams SSE over fetch', async () => {
    const ctrl = new AbortController();
    const res = await demoFetch(`${API}/activity/stream`, { signal: ctrl.signal });
    expect(res.headers.get('content-type')).toBe('text/event-stream');
    const reader = res.body!.getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    expect(first).toBe(': connected\n\n');
    const a = await newAccount();
    const chunk = new TextDecoder().decode((await reader.read()).value);
    expect(chunk).toMatch(/^event: activity\nid: [0-9a-f-]+\ndata: \{.*"accountId":"/);
    expect(chunk).toContain(a.id);
    ctrl.abort();
  });
});

describe('DemoEventSource', () => {
  it('opens, delivers the visitor’s own transfers as activity events, and closes', async () => {
    const es = new DemoEventSource(`${API}/activity/stream`);
    const opened = new Promise<void>((resolve) => (es.onopen = () => resolve()));
    const received: ActivityItem[] = [];
    es.addEventListener('activity', (ev) =>
      received.push(JSON.parse((ev as MessageEvent<string>).data) as ActivityItem),
    );
    await opened;
    expect(es.readyState).toBe(1);
    const a = await newAccount();
    await vi.waitFor(() => expect(received.some((i) => i.accountId === a.id)).toBe(true));
    es.close();
    expect(es.readyState).toBe(2);
    const count = received.length;
    await newAccount();
    await new Promise((r) => setTimeout(r, 250));
    expect(received).toHaveLength(count);
  });

  it('plugs into ActivityFeed as its makeSource dependency', async () => {
    const feed = new ActivityFeed({
      recent: async (limit) =>
        (await get(`/activity?limit=${limit}`)).json as unknown as ActivityItem[],
      makeSource: demoEventSourceFactory,
    });
    feed.start();
    await vi.waitFor(() =>
      expect(feed.getSnapshot()).toMatchObject({ status: 'live', loaded: true }),
    );
    expect(feed.getSnapshot().items).toHaveLength(50);
    const a = await newAccount();
    await vi.waitFor(() => expect(feed.getSnapshot().items[0]?.accountId).toBe(a.id));
    feed.stop();
  });

  it('fails like an HTTP error for other URLs', async () => {
    const es = new DemoEventSource('/api/v1/nope');
    await new Promise<void>((resolve) => (es.onerror = () => resolve()));
    expect(es.readyState).toBe(2);
  });

  it('runs the background simulation only while open and visible', async () => {
    configureDemo({ simulate: true, simulationInterval: [5, 10] });
    let hidden = false;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    const es = new DemoEventSource(`${API}/activity/stream`);
    const received: ActivityItem[] = [];
    es.addEventListener('activity', (ev) =>
      received.push(JSON.parse((ev as MessageEvent<string>).data) as ActivityItem),
    );
    await vi.waitFor(() => expect(received.length).toBeGreaterThan(2), { timeout: 2000 });
    hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise((r) => setTimeout(r, 200));
    const paused = received.length;
    await new Promise((r) => setTimeout(r, 150));
    expect(received.length).toBe(paused);
    es.close();
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise((r) => setTimeout(r, 100));
    expect(received.length).toBe(paused);
    expect(runtime().engine.reconciliation(NOW).balanced).toBe(true);
    Reflect.deleteProperty(document, 'hidden');
  });
});

describe('simulation and persistence', () => {
  it('keeps the books balanced over many simulated steps', () => {
    const rt = runtime();
    const before = rt.engine.allTransfers().length;
    const r = mulberry32(11);
    for (let i = 0; i < 300; i++) simulateStep(rt, NOW + i * 3000, r);
    expect(rt.engine.allTransfers().length).toBeGreaterThan(before + 250);
    const recon = rt.engine.reconciliation(NOW);
    expect(recon.accountMismatches).toEqual([]);
    expect(recon.balanced).toBe(true);
    for (const a of rt.engine.allAccounts()) {
      if (a.flags.debitsMustNotExceedCredits) expect(a.dp + a.dP).toBeLessThanOrEqual(a.cP);
      if (a.flags.creditsMustNotExceedDebits) expect(a.cp + a.cP).toBeLessThanOrEqual(a.dP);
    }
  });

  it('persists to localStorage, restores after a reload, and resets', async () => {
    const a = await newAccount();
    flushPersist();
    const raw = localStorage.getItem(STORAGE_KEY);
    expect(raw).toBeTruthy();
    expect(JSON.parse(raw!)).toMatchObject({ v: 1 });
    resetDemo(); // also clears storage; put the saved copy back to simulate a reload
    localStorage.setItem(STORAGE_KEY, raw!);
    expect((await get(`/accounts/${a.id}`)).status).toBe(200);
    resetDemo();
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    expect((await get(`/accounts/${a.id}`)).status).toBe(404);
  });

  it('falls back to memory when storage is full', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    const a = await newAccount();
    flushPersist();
    expect((await get(`/accounts/${a.id}`)).status).toBe(200);
  });

  it('ignores a stored state with another version', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 999, engine: {} }));
    expect((await get('/ledgers')).status).toBe(200);
    expect((await get('/reconciliation')).json?.['balanced']).toBe(true);
  });
});
