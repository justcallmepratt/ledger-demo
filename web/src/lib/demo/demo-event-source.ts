/**
 * An EventSource look-alike for `GET /api/v1/activity/stream` in the demo. It satisfies the
 * `EventSourceLike` shape that lib/activity-feed.ts needs (readyState, onopen, onerror,
 * addEventListener('activity', ...), close) and is a real EventTarget, so it can also stand in
 * for `globalThis.EventSource`.
 *
 * While at least one source is open and the page is visible, the shared hub runs the
 * background marketplace simulation (a new purchase/top-up/authorisation every ~2-5 s).
 */
import type { ActivityItem } from '../api/models';
import { formatSse } from './demo-fetch';
import { config, hub, runtime } from './runtime';

const STREAM_PATH = '/api/v1/activity/stream';
/** Delivery lag after the write, like the backend's outbox -> Kafka -> projector path. */
const PROJECTION_LAG_MS = 150;

export class DemoEventSource extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSED = 2;

  readonly url: string;
  readonly withCredentials = false;
  readyState = 0;
  onopen: ((ev: Event) => unknown) | null = null;
  onerror: ((ev: Event) => unknown) | null = null;
  onmessage: ((ev: MessageEvent<string>) => unknown) | null = null;

  private unsubscribe: (() => void) | null = null;
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();

  /** Same signature as EventSource; `withCredentials` is irrelevant in the demo. */
  constructor(url: string | URL, init?: EventSourceInit) {
    super();
    void init;
    const base = globalThis.location?.href ?? 'http://demo.invalid/';
    const resolved = new URL(String(url), base);
    this.url = resolved.href;
    const [min, max] = config.latency;
    this.later(min + Math.random() * (max - min), () => {
      if (this.readyState === DemoEventSource.CLOSED) return;
      if (resolved.pathname !== STREAM_PATH) {
        // Like an HTTP error response: the source closes and does not retry.
        this.readyState = DemoEventSource.CLOSED;
        this.fire('error', new Event('error'));
        return;
      }
      runtime(); // seeds lazily so the simulation has data
      this.readyState = DemoEventSource.OPEN;
      this.fire('open', new Event('open'));
      this.unsubscribe = hub.subscribe((item) => this.deliverLater(item));
    });
  }

  /** Typed like activity-feed's EventSourceLike: listeners receive MessageEvent<string>. */
  override addEventListener(
    type: string,
    listener: (ev: MessageEvent<string>) => unknown,
    options?: boolean | AddEventListenerOptions,
  ): void;
  override addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: boolean | AddEventListenerOptions,
  ): void;
  override addEventListener(
    type: string,
    listener: unknown,
    options?: boolean | AddEventListenerOptions,
  ): void {
    super.addEventListener(type, listener as EventListenerOrEventListenerObject | null, options);
  }

  override removeEventListener(
    type: string,
    listener: (ev: MessageEvent<string>) => unknown,
    options?: boolean | EventListenerOptions,
  ): void;
  override removeEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: boolean | EventListenerOptions,
  ): void;
  override removeEventListener(
    type: string,
    listener: unknown,
    options?: boolean | EventListenerOptions,
  ): void {
    super.removeEventListener(type, listener as EventListenerOrEventListenerObject | null, options);
  }

  close(): void {
    this.readyState = DemoEventSource.CLOSED;
    this.unsubscribe?.();
    this.unsubscribe = null;
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
  }

  private later(ms: number, fn: () => void): void {
    const t = setTimeout(() => {
      this.timers.delete(t);
      fn();
    }, ms);
    this.timers.add(t);
  }

  private deliverLater(item: ActivityItem): void {
    this.later(PROJECTION_LAG_MS, () => {
      if (this.readyState !== DemoEventSource.OPEN) return;
      const ev = new MessageEvent<string>('activity', {
        data: JSON.stringify(item),
        lastEventId: item.eventId,
        origin: new URL(this.url).origin,
      });
      this.fire('activity', ev);
    });
  }

  private fire(type: 'open' | 'error' | 'activity', ev: Event): void {
    if (type === 'open') this.onopen?.(ev);
    if (type === 'error') this.onerror?.(ev);
    this.dispatchEvent(ev);
  }
}

/** Matches activity-feed's EventSourceFactory: `(url) => EventSourceLike`. */
export const demoEventSourceFactory = (url: string): DemoEventSource => new DemoEventSource(url);

export { formatSse };
