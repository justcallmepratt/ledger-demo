/**
 * `fetch` for the demo: answers `/api/v1/...` from the in-browser engine with real `Response`
 * objects (status codes, JSON bodies and RFC 9457 problem+json errors as in docs/API.md and
 * the backend's ApiExceptionHandler). Everything else passes through to the real fetch.
 */
import type { AccountFlags, PendingStatus, TransferFlags } from '../api/models';
import {
  DEFAULT_LIMIT,
  DemoApiError,
  MAX_TIMEOUT_SECONDS,
  NO_ACCOUNT_FLAGS,
  accountView,
  checkLimit,
  isUuid,
  statusForResult,
  transferView,
  type AccountInput,
  type TransferInput,
} from './ledger-engine';
import { config, hub, runExpiry, runtime, schedulePersist } from './runtime';
import type { FieldError } from '../api/models';

const API = '/api/v1';
const MAX_BODY_BYTES = 256 * 1024;

const REASONS: Record<number, string> = {
  400: 'Bad Request',
  404: 'Not Found',
  405: 'Method Not Allowed',
  409: 'Conflict',
  411: 'Length Required',
  413: 'Content Too Large',
  415: 'Unsupported Media Type',
  422: 'Unprocessable Entity',
  500: 'Internal Server Error',
};

/** The real fetch, captured before installDemo() replaces the global. */
let passthrough: typeof fetch | null = null;

export function setPassthroughFetch(f: typeof fetch): void {
  passthrough = f;
}

// ---------------------------------------------------------------- responses

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers },
  });
}

function problem(
  status: number,
  code: string,
  detail: string,
  instance: string,
  errors: FieldError[] = [],
): Response {
  const body: Record<string, unknown> = {
    type: `urn:ledger-core:problem:${code}`,
    title: REASONS[status] ?? 'Error',
    status,
    detail,
    instance,
    code,
  };
  if (errors.length > 0) body['errors'] = errors;
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/problem+json', 'cache-control': 'no-store' },
  });
}

/** A JSON body that Jackson could not map (wrong type, bad UUID, broken JSON). */
class Unreadable extends Error {}

function bindErrors(errors: FieldError[]): DemoApiError {
  return new DemoApiError(400, 'invalid_request', 'Request validation failed', errors);
}

// ---------------------------------------------------------------- request DTO binding

type Json = Record<string, unknown>;

function isObject(v: unknown): v is Json {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function optUuid(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string' || !isUuid(v)) throw new Unreadable();
  return v.toLowerCase();
}

/** Jackson Integer: JSON integers and integer strings, within int32. */
function optInt(v: unknown): number | null {
  if (v === undefined || v === null) return null;
  let n: number;
  if (typeof v === 'number') n = Math.trunc(v);
  else if (typeof v === 'string' && /^[+-]?\d+$/.test(v.trim())) n = Number(v.trim());
  else throw new Unreadable();
  if (!Number.isFinite(n) || n > 2147483647 || n < -2147483648) throw new Unreadable();
  return n;
}

function optString(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  throw new Unreadable();
}

function optBool(v: unknown): boolean {
  if (v === undefined || v === null) return false;
  if (typeof v !== 'boolean') throw new Unreadable();
  return v;
}

const AMOUNT_RE = /^(0|[1-9][0-9]{0,18})$/;

/** Bean-validation pass of a TransferRequest; returns violations with `prefix`ed field names. */
function validateTransfer(raw: unknown, prefix: string, errors: FieldError[]): Json {
  if (!isObject(raw)) throw new Unreadable();
  const err = (field: string, message: string) => errors.push({ field: prefix + field, message });
  if (raw['id'] === undefined || raw['id'] === null) err('id', 'must not be null');
  else optUuid(raw['id']);
  optUuid(raw['debitAccountId']);
  optUuid(raw['creditAccountId']);
  optUuid(raw['pendingId']);
  const amount = optString(raw['amount']);
  if (amount !== null && !AMOUNT_RE.test(amount))
    err('amount', 'must be a non-negative integer string');
  const ledger = optInt(raw['ledger']);
  if (ledger !== null && ledger < 1) err('ledger', 'must be greater than or equal to 1');
  const code = optInt(raw['code']);
  if (code !== null && code < 1) err('code', 'must be greater than or equal to 1');
  if (code !== null && code > 65535) err('code', 'must be less than or equal to 65535');
  const timeout = optInt(raw['timeoutSeconds']);
  if (timeout !== null && timeout < 0) err('timeoutSeconds', 'must be greater than or equal to 0');
  if (timeout !== null && timeout > MAX_TIMEOUT_SECONDS) {
    err('timeoutSeconds', `must be less than or equal to ${MAX_TIMEOUT_SECONDS}`);
  }
  const reference = optString(raw['reference']);
  if (reference !== null && reference.length > 64)
    err('reference', 'size must be between 0 and 64');
  const flags = raw['flags'];
  if (flags !== undefined && flags !== null) {
    if (!isObject(flags)) throw new Unreadable();
    for (const k of ['linked', 'pending', 'postPendingTransfer', 'voidPendingTransfer'])
      optBool(flags[k]);
  }
  return raw;
}

/** TransferRequest.toDomain(): the checks that run after bean validation. */
function toTransferInput(raw: Json): TransferInput {
  const f = isObject(raw['flags']) ? raw['flags'] : {};
  const flags: TransferFlags = {
    linked: optBool(f['linked']),
    pending: optBool(f['pending']),
    postPendingTransfer: optBool(f['postPendingTransfer']),
    voidPendingTransfer: optBool(f['voidPendingTransfer']),
  };
  const amountText = optString(raw['amount']);
  let amount = 0n;
  if (amountText !== null) {
    amount = BigInt(amountText);
    if (amount > 9223372036854775807n) {
      throw DemoApiError.invalid('amount', 'must fit in a signed 64-bit integer');
    }
  }
  const input: TransferInput = {
    id: optUuid(raw['id'])!,
    debitAccountId: optUuid(raw['debitAccountId']),
    creditAccountId: optUuid(raw['creditAccountId']),
    amount,
    ledger: optInt(raw['ledger']) ?? 0,
    code: optInt(raw['code']) ?? 0,
    flags,
    pendingId: optUuid(raw['pendingId']),
    timeoutSeconds: optInt(raw['timeoutSeconds']) ?? 0,
    reference: optString(raw['reference']),
  };
  if (!flags.postPendingTransfer && !flags.voidPendingTransfer) {
    const required = 'is required unless the transfer posts or voids a pending transfer';
    if (input.debitAccountId === null) throw DemoApiError.invalid('debitAccountId', required);
    if (input.creditAccountId === null) throw DemoApiError.invalid('creditAccountId', required);
    if (raw['ledger'] === undefined || raw['ledger'] === null)
      throw DemoApiError.invalid('ledger', required);
    if (raw['code'] === undefined || raw['code'] === null)
      throw DemoApiError.invalid('code', required);
  }
  return input;
}

function toAccountInput(raw: unknown): AccountInput {
  if (!isObject(raw)) throw new Unreadable();
  const errors: FieldError[] = [];
  const err = (field: string, message: string) => errors.push({ field, message });
  const id = optUuid(raw['id']);
  if (id === null) err('id', 'must not be null');
  const ledger = optInt(raw['ledger']);
  if (ledger === null) err('ledger', 'must not be null');
  else if (ledger <= 0) err('ledger', 'must be greater than 0');
  const code = optInt(raw['code']);
  if (code === null) err('code', 'must not be null');
  else if (code < 1) err('code', 'must be greater than or equal to 1');
  else if (code > 65535) err('code', 'must be less than or equal to 65535');
  const name = optString(raw['name']);
  if (name === null || name.trim() === '') err('name', 'must not be blank');
  if (name !== null && name.length > 100) err('name', 'size must be between 0 and 100');
  const rawFlags = raw['flags'];
  let flags: AccountFlags = { ...NO_ACCOUNT_FLAGS };
  let closed = false;
  if (rawFlags !== undefined && rawFlags !== null) {
    if (!isObject(rawFlags)) throw new Unreadable();
    flags = {
      debitsMustNotExceedCredits: optBool(rawFlags['debitsMustNotExceedCredits']),
      creditsMustNotExceedDebits: optBool(rawFlags['creditsMustNotExceedDebits']),
      history: optBool(rawFlags['history']),
      closed: false,
    };
    closed = optBool(rawFlags['closed']);
  }
  if (errors.length > 0) throw bindErrors(errors);
  if (closed) throw DemoApiError.invalid('flags.closed', 'is not allowed at creation');
  return { id: id!, ledger: ledger!, code: code!, name: name!, flags };
}

// ---------------------------------------------------------------- query parameters

function intParam(q: URLSearchParams, name: string, fallback: number): number {
  const v = q.get(name);
  if (v === null) return fallback;
  if (!/^[+-]?\d+$/.test(v) || Math.abs(Number(v)) > 2147483647) {
    throw new DemoApiError(400, 'invalid_request', `Invalid value for parameter '${name}'`, [
      { field: name, message: 'has an invalid value' },
    ]);
  }
  return Number(v);
}

function cursorParam(q: URLSearchParams): string | null {
  return q.get('cursor');
}

const PENDING_STATUSES: PendingStatus[] = ['PENDING', 'POSTED', 'VOIDED', 'EXPIRED'];

function statusParam(q: URLSearchParams): PendingStatus | null {
  const v = q.get('pendingStatus');
  if (v === null || v.trim() === '') return null;
  const s = v.trim() as PendingStatus;
  if (!PENDING_STATUSES.includes(s)) {
    throw new DemoApiError(400, 'invalid_request', "Invalid value for parameter 'pendingStatus'", [
      { field: 'pendingStatus', message: 'has an invalid value' },
    ]);
  }
  return s;
}

function pathId(raw: string): string {
  const id = decodeURIComponent(raw);
  if (!isUuid(id)) {
    throw new DemoApiError(400, 'invalid_request', "Invalid value for parameter 'id'", [
      { field: 'id', message: 'has an invalid value' },
    ]);
  }
  return id.toLowerCase();
}

// ---------------------------------------------------------------- router

interface Req {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: Headers;
  body: string | null;
  signal: AbortSignal | null;
}

function methodNotAllowed(req: Req, allowed: string): Response {
  const r = problem(
    405,
    'method_not_allowed',
    `Method '${req.method}' is not supported.`,
    API + req.path,
  );
  r.headers.set('allow', allowed);
  return r;
}

function parseJsonBody(req: Req): unknown {
  const type = req.headers.get('content-type') ?? '';
  if (!/^application\/([\w.+-]*\+)?json\b/i.test(type.trim())) {
    throw new DemoApiError(
      415,
      'unsupported_media_type',
      `Content-Type '${type}' is not supported.`,
    );
  }
  if (req.body !== null && new TextEncoder().encode(req.body).length > MAX_BODY_BYTES) {
    throw new DemoApiError(
      413,
      'payload_too_large',
      `Request body exceeds ${MAX_BODY_BYTES} bytes`,
    );
  }
  if (req.body === null || req.body === '') throw new Unreadable();
  try {
    return JSON.parse(req.body) as unknown;
  } catch {
    throw new Unreadable();
  }
}

function route(req: Req): Response {
  const rt = runtime();
  runExpiry(rt);
  const { engine } = rt;
  const now = config.now();
  const p = req.path;
  const q = req.query;
  const limit = () => checkLimit(intParam(q, 'limit', DEFAULT_LIMIT));
  const isGet = req.method === 'GET' || req.method === 'HEAD';

  if (p === '/ledgers') {
    if (!isGet) return methodNotAllowed(req, 'GET');
    return json(200, engine.ledgers);
  }
  if (p === '/accounts') {
    if (req.method === 'POST') {
      const input = toAccountInput(parseJsonBody(req));
      const { created, account } = engine.createAccount(input, now);
      if (created) schedulePersist();
      const body = accountView(account);
      return created
        ? json(201, body, { location: `${API}/accounts/${body.id}` })
        : json(200, body);
    }
    if (!isGet) return methodNotAllowed(req, 'GET, POST');
    return json(200, engine.listAccounts(limit(), cursorParam(q)));
  }
  let m = /^\/accounts\/([^/]+)(?:\/(transfers|balances))?$/.exec(p);
  if (m) {
    if (!isGet) return methodNotAllowed(req, 'GET');
    const id = pathId(m[1]!);
    if (m[2] === 'transfers') {
      const l = limit();
      return json(200, engine.accountTransfers(id, l, cursorParam(q)));
    }
    if (m[2] === 'balances') {
      const l = limit();
      return json(200, engine.accountBalances(id, l, cursorParam(q)));
    }
    return json(200, accountView(engine.getAccount(id)));
  }
  if (p === '/transfers') {
    if (req.method === 'POST') {
      const raw = parseJsonBody(req);
      const errors: FieldError[] = [];
      validateTransfer(raw, '', errors);
      if (errors.length > 0) throw bindErrors(errors);
      const r = engine.submit(toTransferInput(raw as Json), now);
      if (r.code === 'created') schedulePersist();
      if (r.code === 'created' || r.code === 'exists') {
        const body = transferView(r.transfer!);
        return r.code === 'created'
          ? json(201, body, { location: `${API}/transfers/${body.id}` })
          : json(200, body);
      }
      const status = statusForResult(r.code);
      return problem(status, r.code, r.detail ?? `Transfer rejected: ${r.code}`, API + p);
    }
    if (!isGet) return methodNotAllowed(req, 'GET, POST');
    const status = statusParam(q);
    return json(200, engine.listTransfers(status, limit(), cursorParam(q)));
  }
  if (p === '/transfers/batch') {
    if (req.method !== 'POST') return methodNotAllowed(req, 'POST');
    const raw = parseJsonBody(req);
    if (!isObject(raw)) throw new Unreadable();
    const list = raw['transfers'];
    if (list === undefined || list === null)
      throw bindErrors([{ field: 'transfers', message: 'must not be null' }]);
    if (!Array.isArray(list)) throw new Unreadable();
    const errors: FieldError[] = [];
    if (list.length < 1 || list.length > 100) {
      errors.push({ field: 'transfers', message: 'size must be between 1 and 100' });
    }
    list.forEach((item, i) => validateTransfer(item, `transfers[${i}].`, errors));
    if (errors.length > 0) throw bindErrors(errors);
    const inputs = list.map((item, i) => {
      try {
        return toTransferInput(item as Json);
      } catch (e) {
        if (e instanceof DemoApiError) {
          throw new DemoApiError(
            e.status,
            e.code,
            e.message,
            e.errors.map((f) => ({ field: `transfers[${i}].${f.field}`, message: f.message })),
          );
        }
        throw e;
      }
    });
    const results = engine.submitBatch(inputs, now);
    if (results.some((r) => r.code === 'created')) schedulePersist();
    return json(200, {
      results: results.map((r) => ({
        index: r.index,
        id: r.id,
        code: r.code,
        transfer: r.transfer ? transferView(r.transfer) : null,
        detail: r.detail,
      })),
    });
  }
  m = /^\/transfers\/([^/]+)$/.exec(p);
  if (m) {
    if (!isGet) return methodNotAllowed(req, 'GET');
    return json(200, transferView(engine.getTransfer(pathId(m[1]!))));
  }
  if (p === '/reconciliation') {
    if (!isGet) return methodNotAllowed(req, 'GET');
    return json(200, engine.reconciliation(now));
  }
  if (p === '/activity') {
    if (!isGet) return methodNotAllowed(req, 'GET');
    return json(200, engine.activity(limit()));
  }
  if (p === '/activity/stream') {
    if (!isGet) return methodNotAllowed(req, 'GET');
    return sseResponse(req);
  }
  return problem(404, 'not_found', `No endpoint ${req.method} ${API}${p}.`, API + p);
}

/** `GET /activity/stream` as a streaming text/event-stream body (for fetch-based readers). */
function sseResponse(req: Req): Response {
  const encoder = new TextEncoder();
  const lastEventId = req.headers.get('last-event-id');
  let unsubscribe: (() => void) | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  const stop = () => {
    unsubscribe?.();
    unsubscribe = null;
    if (heartbeat !== null) clearInterval(heartbeat);
    heartbeat = null;
  };
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (text: string) => {
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          stop();
        }
      };
      send(': connected\n\n');
      if (lastEventId) {
        for (const item of runtime().engine.activitySince(lastEventId) ?? []) send(formatSse(item));
      }
      unsubscribe = hub.subscribe((item) => send(formatSse(item)));
      heartbeat = setInterval(() => send(': heartbeat\n\n'), 15_000);
      req.signal?.addEventListener('abort', () => {
        stop();
        try {
          controller.close();
        } catch {
          // already closed
        }
      });
    },
    cancel: stop,
  });
  return new Response(stream, {
    status: 200,
    headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' },
  });
}

export function formatSse(item: { eventId: string }): string {
  return `event: activity\nid: ${item.eventId}\ndata: ${JSON.stringify(item)}\n\n`;
}

// ---------------------------------------------------------------- entry point

function isApiUrl(url: URL): boolean {
  const origin = globalThis.location?.origin;
  const sameOrigin =
    url.origin === 'http://demo.invalid' || (origin !== undefined && url.origin === origin);
  return sameOrigin && (url.pathname === API || url.pathname.startsWith(`${API}/`));
}

function abortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError');
}

function delay(ms: number, signal: AbortSignal | null): Promise<void> {
  if (ms <= 0) return signal?.aborted ? Promise.reject(abortError()) : Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(abortError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Drop-in `fetch` for the demo. `/api/v1/...` (relative, or same-origin absolute) is answered
 * by the in-browser engine after 40-120 ms of simulated latency; any other URL is passed to
 * the real fetch.
 */
export async function demoFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = typeof Request !== 'undefined' && input instanceof Request ? input : null;
  const href = request ? request.url : input instanceof URL ? input.href : String(input);
  const base = globalThis.location?.href ?? 'http://demo.invalid/';
  const url = new URL(href, base);
  if (!isApiUrl(url)) {
    const real = passthrough ?? globalThis.fetch;
    if (real === demoFetch) throw new TypeError('demoFetch: no passthrough fetch available');
    return real(input, init);
  }
  const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();
  const headers = new Headers(request?.headers);
  new Headers(init?.headers).forEach((v, k) => headers.set(k, v));
  let body: string | null = null;
  if (init?.body !== undefined && init.body !== null) {
    body = typeof init.body === 'string' ? init.body : await new Response(init.body).text();
  } else if (request && method !== 'GET' && method !== 'HEAD') {
    body = await request.text();
  }
  const signal = init?.signal ?? request?.signal ?? null;
  const [min, max] = config.latency;
  await delay(min + Math.random() * (max - min), signal);
  const req: Req = {
    method,
    path: url.pathname.slice(API.length) || '/',
    query: url.searchParams,
    headers,
    body,
    signal,
  };
  try {
    return route(req);
  } catch (e) {
    const instance = API + req.path;
    if (e instanceof DemoApiError) return problem(e.status, e.code, e.message, instance, e.errors);
    if (e instanceof Unreadable) {
      return problem(400, 'invalid_request', 'Malformed or unreadable JSON request body', instance);
    }
    return problem(500, 'internal_error', 'Internal server error', instance);
  }
}
