import { ACTIVITY_STREAM_URL, api } from './api/client';
import type { ActivityItem } from './api/models';
import { DEMO_MODE, demoEventSourceFactory } from './demo';

export const FEED_CAP = 200;
export const INITIAL_LIMIT = 50;
export const RECONNECT_BASE_MS = 1000;
export const RECONNECT_MAX_MS = 30000;

/** The part of EventSource the feed needs (so tests can provide a fake). */
export interface EventSourceLike {
  readonly readyState: number;
  onopen: ((ev: Event) => unknown) | null;
  onerror: ((ev: Event) => unknown) | null;
  addEventListener(type: string, listener: (ev: MessageEvent<string>) => unknown): void;
  close(): void;
}

export type EventSourceFactory = (url: string) => EventSourceLike;

export const browserEventSource: EventSourceFactory = (url) =>
  new EventSource(url) as unknown as EventSourceLike;

/** EventSource.CLOSED. */
const CLOSED = 2;

export type ConnectionStatus = 'connecting' | 'live' | 'reconnecting' | 'closed';

export interface FeedState {
  items: ActivityItem[];
  status: ConnectionStatus;
  loaded: boolean;
  loadFailed: boolean;
}

export interface FeedDeps {
  recent: (limit: number) => Promise<ActivityItem[]>;
  makeSource: EventSourceFactory;
}

const defaultDeps: FeedDeps = {
  recent: (limit) => api.activity(limit),
  makeSource: DEMO_MODE ? demoEventSourceFactory : browserEventSource,
};

/**
 * Live activity feed: the initial `GET /activity`, then `activity` events from the SSE stream.
 * Newest first (by occurredAt, then seq), capped at 200, deduplicated by eventId,
 * auto-reconnecting with exponential backoff. Framework-free: React reads it through
 * useSyncExternalStore (see useActivityFeed).
 */
export class ActivityFeed {
  private state: FeedState = { items: [], status: 'connecting', loaded: false, loadFailed: false };
  private readonly listeners = new Set<() => void>();
  private source: EventSourceLike | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private attempts = 0;
  private stopped = false;
  private started = false;

  constructor(private readonly deps: FeedDeps = defaultDeps) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = (): FeedState => this.state;

  start(): void {
    if (this.started) return;
    this.started = true;
    this.stopped = false;
    this.loadInitial();
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    this.started = false;
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.source?.close();
    this.source = null;
    this.set({ status: 'closed' });
  }

  private set(patch: Partial<FeedState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }

  /** Re-fetches recent history (on start and after a reconnect, to close gaps). */
  private loadInitial(): void {
    this.deps.recent(INITIAL_LIMIT).then(
      (list) => {
        if (this.stopped) return;
        this.set({ loadFailed: false, loaded: true });
        this.merge(list);
      },
      () => {
        if (this.stopped) return;
        this.set({ loadFailed: true, loaded: true });
      },
    );
  }

  private connect(): void {
    if (this.stopped) return;
    this.set({ status: this.attempts === 0 ? 'connecting' : 'reconnecting' });
    const source = this.deps.makeSource(ACTIVITY_STREAM_URL);
    this.source = source;
    source.onopen = () => {
      this.attempts = 0;
      this.set({ status: 'live' });
    };
    source.addEventListener('activity', (ev) => this.onEvent(ev.data));
    source.onerror = () => {
      if (this.stopped) return;
      this.set({ status: 'reconnecting' });
      // A CLOSED source will not retry by itself (e.g. the server answered with an HTTP error).
      if (source.readyState === CLOSED) {
        source.close();
        this.scheduleReconnect();
      }
    };
  }

  private scheduleReconnect(): void {
    if (this.retryTimer !== null) return;
    const delay = Math.min(RECONNECT_BASE_MS * 2 ** this.attempts, RECONNECT_MAX_MS);
    this.attempts++;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.stopped) return;
      // A fresh EventSource has no Last-Event-ID, so refill the gap from the REST feed.
      this.loadInitial();
      this.connect();
    }, delay);
  }

  private onEvent(data: string): void {
    let item: unknown;
    try {
      item = JSON.parse(data);
    } catch {
      return;
    }
    if (isActivityItem(item)) this.merge([item]);
  }

  /** Merges items (any order), dedupes by eventId, keeps newest first, caps the list. */
  private merge(incoming: ActivityItem[]): void {
    if (incoming.length === 0) return;
    const current = this.state.items;
    const seen = new Set(current.map((i) => i.eventId));
    const fresh = incoming.filter((i) => !seen.has(i.eventId));
    if (fresh.length === 0) return;
    this.set({ items: [...fresh, ...current].sort(compareNewestFirst).slice(0, FEED_CAP) });
  }
}

/** Newest first: by occurredAt, ties broken by seq (BigInt-safe). */
function compareNewestFirst(a: ActivityItem, b: ActivityItem): number {
  const ta = Date.parse(a.occurredAt);
  const tb = Date.parse(b.occurredAt);
  if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) return tb - ta;
  const sa = seqOf(a.seq);
  const sb = seqOf(b.seq);
  if (sa !== null && sb !== null && sa !== sb) return sa > sb ? -1 : 1;
  return 0;
}

function seqOf(seq: string): bigint | null {
  return /^\d+$/.test(seq) ? BigInt(seq) : null;
}

export function isActivityItem(v: unknown): v is ActivityItem {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o['eventId'] === 'string' &&
    typeof o['type'] === 'string' &&
    typeof o['summary'] === 'string' &&
    typeof o['occurredAt'] === 'string'
  );
}
