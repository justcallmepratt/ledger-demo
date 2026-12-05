import { account, mockFetch, problemBody, transfer } from '@/test/fixtures';
import { api, toQuery } from './client';
import { ApiProblem } from './problem';

async function rejection(p: Promise<unknown>): Promise<ApiProblem> {
  try {
    await p;
  } catch (e) {
    return e as ApiProblem;
  }
  throw new Error('expected a rejection');
}

describe('api client', () => {
  it('GETs /ledgers with JSON and problem+json Accept', async () => {
    const { calls } = mockFetch({
      'GET /api/v1/ledgers': { body: [{ id: 840, currency: 'USD', assetScale: 2 }] },
    });
    expect(await api.ledgers()).toEqual([{ id: 840, currency: 'USD', assetScale: 2 }]);
    expect(calls[0]?.headers.get('Accept')).toBe('application/json, application/problem+json');
    expect(calls[0]?.headers.has('Content-Type')).toBe(false);
  });

  it('lists accounts with limit and cursor, omitting empty ones', async () => {
    const { calls } = mockFetch({
      'GET /api/v1/accounts': { body: { items: [], nextCursor: null } },
    });
    await api.accounts({ limit: 50 });
    await api.accounts({ limit: 50, cursor: 'abc=' });
    expect(calls[0]?.query.get('limit')).toBe('50');
    expect(calls[0]?.query.has('cursor')).toBe(false);
    expect(calls[1]?.query.get('cursor')).toBe('abc=');
  });

  it('allAccounts follows nextCursor until it is null', async () => {
    const [a1, a2, a3] = [account({ id: 'a1' }), account({ id: 'a2' }), account({ id: 'a3' })];
    mockFetch({
      'GET /api/v1/accounts': (c) =>
        c.query.get('cursor') === 'c1'
          ? { body: { items: [a3], nextCursor: null } }
          : { body: { items: [a1, a2], nextCursor: 'c1' } },
    });
    expect(await api.allAccounts(2)).toEqual([a1, a2, a3]);
  });

  it('url-encodes ids', async () => {
    const { calls } = mockFetch({ 'GET /api/v1/accounts/a%2Fb%20c': { body: account() } });
    await api.account('a/b c');
    expect(calls[0]?.path).toBe('/api/v1/accounts/a%2Fb%20c');
  });

  it('reports 201 as created and 200 as a replay, sending the JSON body', async () => {
    let status = 201;
    const { calls } = mockFetch({ 'POST /api/v1/accounts': () => ({ status, body: account() }) });
    const body = { id: 'x', ledger: 840, code: 1, name: 'N', flags: { history: true } };
    expect((await api.createAccount(body)).replay).toBe(false);
    status = 200;
    expect((await api.createAccount(body)).replay).toBe(true);
    expect(calls[0]?.body).toEqual(body);
    expect(calls[0]?.headers.get('Content-Type')).toBe('application/json');
  });

  it('turns a 409 into an ApiProblem with its code and detail', async () => {
    mockFetch({
      'POST /api/v1/accounts': {
        status: 409,
        body: problemBody('exists_with_different_fields', 409, { detail: 'name differs' }),
      },
    });
    const err = await rejection(api.createAccount({ id: 'x', ledger: 840, code: 1, name: 'N' }));
    expect(err).toBeInstanceOf(ApiProblem);
    expect(err.code).toBe('exists_with_different_fields');
    expect(err.status).toBe(409);
    expect(err.detail).toBe('name differs');
  });

  it('fetches an account’s transfers and balances with paging params', async () => {
    const { calls } = mockFetch({
      'GET /api/v1/accounts/abc/transfers': { body: { items: [], nextCursor: null } },
      'GET /api/v1/accounts/abc/balances': { body: { items: [], nextCursor: null } },
    });
    await api.accountTransfers('abc', { limit: 25, cursor: 'c' });
    await api.accountBalances('abc');
    expect(calls[0]?.query.get('limit')).toBe('25');
    expect(calls[0]?.query.get('cursor')).toBe('c');
    expect(calls[1]?.path).toBe('/api/v1/accounts/abc/balances');
  });

  it('keeps amounts beyond 2^53 exact in the request body', async () => {
    const { calls } = mockFetch({ 'POST /api/v1/transfers': { status: 201, body: transfer() } });
    await api.createTransfer({ id: 't', amount: '9223372036854775807' });
    expect(calls[0]?.body).toEqual({ id: 't', amount: '9223372036854775807' });
  });

  it.each([
    ['amount_must_be_positive', 400],
    ['debit_account_not_found', 404],
    ['exceeds_credits', 422],
    ['exists_with_different_fields', 409],
  ])('maps problem+json %s (%i) to a non-retryable ApiProblem', async (code, status) => {
    mockFetch({ 'POST /api/v1/transfers': { status, body: problemBody(code, status) } });
    const err = await rejection(api.createTransfer({ id: 't', amount: '1' }));
    expect(err.code).toBe(code);
    expect(err.status).toBe(status);
    expect(err.retryable).toBe(false);
  });

  it('lists pending transfers and gets one transfer, reconciliation and activity', async () => {
    const { calls } = mockFetch({
      'GET /api/v1/transfers': { body: { items: [], nextCursor: null } },
      'GET /api/v1/transfers/t1': { body: transfer() },
      'GET /api/v1/reconciliation': {
        body: { checkedAt: 'x', balanced: true, ledgers: [], accountMismatches: [] },
      },
      'GET /api/v1/activity': { body: [] },
    });
    await api.transfers({ pendingStatus: 'PENDING', limit: 50, cursor: 'z' });
    await api.transfer('t1');
    expect((await api.reconciliation()).balanced).toBe(true);
    await api.activity(50);
    expect(calls[0]?.query.get('pendingStatus')).toBe('PENDING');
    expect(calls[0]?.query.get('cursor')).toBe('z');
    expect(calls[3]?.query.get('limit')).toBe('50');
  });

  it('turns a network failure into a retryable network_error', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    const err = await rejection(api.accounts());
    expect(err.code).toBe('network_error');
    expect(err.status).toBe(0);
    expect(err.retryable).toBe(true);
  });

  it('passes an abort through unchanged', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new DOMException('aborted', 'AbortError')));
    await expect(api.ledgers()).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('treats a non-JSON 5xx body as a retryable server_error', async () => {
    vi.stubGlobal('fetch', async () => new Response('<html>', { status: 503 }));
    const err = await rejection(api.ledgers());
    expect(err.code).toBe('server_error');
    expect(err.retryable).toBe(true);
  });
});

describe('toQuery', () => {
  it('drops empty values and encodes the rest', () => {
    expect(toQuery({ a: 1, b: null, c: undefined, d: '', e: 'x y' })).toBe('?a=1&e=x+y');
    expect(toQuery({})).toBe('');
  });
});

describe('ApiProblem', () => {
  it('reads problem+json fields, including validation errors', () => {
    const p = ApiProblem.fromResponse(400, {
      title: 'Bad Request',
      status: 400,
      code: 'invalid_request',
      detail: 'Validation failed',
      errors: [{ field: 'name', message: 'must not be blank' }, { nope: true }],
    });
    expect(p.code).toBe('invalid_request');
    expect(p.errors).toEqual([{ field: 'name', message: 'must not be blank' }]);
    expect(p.title).toBe('Bad Request');
    expect(p.message).toBe('Validation failed');
  });

  it('classifies a bare 4xx as unknown and not retryable', () => {
    const p = ApiProblem.fromResponse(418, null);
    expect(p.code).toBe('unknown_error');
    expect(p.retryable).toBe(false);
  });

  it('from() wraps arbitrary values', () => {
    const existing = new ApiProblem({ status: 400, code: 'x' });
    expect(ApiProblem.from(existing)).toBe(existing);
    expect(ApiProblem.from(new Error('boom')).detail).toBe('boom');
    expect(ApiProblem.from('str').code).toBe('unknown_error');
    expect(ApiProblem.is(existing)).toBe(true);
    expect(ApiProblem.is({})).toBe(false);
  });
});
