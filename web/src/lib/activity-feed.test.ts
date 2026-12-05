import type { ActivityItem } from './api/models';
import { FakeEventSource } from '@/test/fake-event-source';
import { mockFetch } from '@/test/fixtures';
import {
  ActivityFeed,
  FEED_CAP,
  RECONNECT_BASE_MS,
  RECONNECT_MAX_MS,
  browserEventSource,
  isActivityItem,
} from './activity-feed';

function item(n: number, over: Partial<ActivityItem> = {}): ActivityItem {
  return {
    eventId: `e${n}`,
    type: 'transfer.created',
    seq: String(n),
    transferId: `t${n}`,
    accountId: null,
    amount: '100',
    ledger: 840,
    occurredAt: new Date(Date.UTC(2026, 10, 26, 8, 0, n)).toISOString(),
    summary: `Transfer ${n}`,
    ...over,
  };
}

/** A controllable `recent()`: every call waits until the test answers it. */
function controlledRecent() {
  const pending: { resolve: (v: ActivityItem[]) => void; reject: (e: unknown) => void }[] = [];
  const recent = vi.fn(
    () => new Promise<ActivityItem[]>((resolve, reject) => pending.push({ resolve, reject })),
  );
  return {
    recent,
    async answer(list: ActivityItem[]) {
      pending.shift()?.resolve(list);
      await Promise.resolve();
      await Promise.resolve();
    },
    async fail() {
      pending.shift()?.reject(new Error('500'));
      await Promise.resolve();
      await Promise.resolve();
    },
  };
}

describe('ActivityFeed', () => {
  let ctl: ReturnType<typeof controlledRecent>;
  let feed: ActivityFeed;
  const ids = () => feed.getSnapshot().items.map((i) => i.eventId);

  beforeEach(() => {
    vi.useFakeTimers();
    FakeEventSource.reset();
    ctl = controlledRecent();
    feed = new ActivityFeed({ recent: ctl.recent, makeSource: (u) => new FakeEventSource(u) });
  });

  async function startWith(initial: ActivityItem[]): Promise<void> {
    feed.start();
    await ctl.answer(initial);
  }

  it('loads the initial feed (newest first) then opens the SSE stream', async () => {
    await startWith([item(3), item(2), item(1)]);
    expect(ctl.recent).toHaveBeenCalledWith(50);
    expect(ids()).toEqual(['e3', 'e2', 'e1']);
    expect(FakeEventSource.instances).toHaveLength(1);
    expect(FakeEventSource.last.url).toBe('/api/v1/activity/stream');
    expect(feed.getSnapshot().status).toBe('connecting');
    FakeEventSource.last.open();
    expect(feed.getSnapshot().status).toBe('live');
    expect(feed.getSnapshot().loaded).toBe(true);
  });

  it('notifies subscribers and stops notifying after unsubscribe', async () => {
    const listener = vi.fn();
    const off = feed.subscribe(listener);
    await startWith([item(1)]);
    expect(listener).toHaveBeenCalled();
    off();
    listener.mockClear();
    FakeEventSource.last.emit('activity', JSON.stringify(item(2)));
    expect(listener).not.toHaveBeenCalled();
  });

  it('puts new `activity` events on top', async () => {
    await startWith([item(2), item(1)]);
    FakeEventSource.last.open();
    FakeEventSource.last.emit('activity', JSON.stringify(item(3)));
    expect(ids()).toEqual(['e3', 'e2', 'e1']);
  });

  it('ignores duplicates (replayed after Last-Event-ID) by eventId', async () => {
    await startWith([item(2), item(1)]);
    FakeEventSource.last.emit('activity', JSON.stringify(item(2)));
    FakeEventSource.last.emit('activity', JSON.stringify(item(3)));
    FakeEventSource.last.emit('activity', JSON.stringify(item(3)));
    expect(ids()).toEqual(['e3', 'e2', 'e1']);
  });

  it('ignores malformed and unknown events', async () => {
    await startWith([]);
    FakeEventSource.last.emit('activity', 'not json');
    FakeEventSource.last.emit('activity', '{"eventId":1}');
    FakeEventSource.last.emit('activity', 'null');
    expect(feed.getSnapshot().items).toEqual([]);
  });

  it('caps the list at 200, dropping the oldest', async () => {
    await startWith([]);
    for (let n = 1; n <= FEED_CAP + 25; n++) {
      FakeEventSource.last.emit('activity', JSON.stringify(item(n)));
    }
    expect(feed.getSnapshot().items).toHaveLength(FEED_CAP);
    expect(ids()[0]).toBe(`e${FEED_CAP + 25}`);
    expect(ids()[FEED_CAP - 1]).toBe('e26');
  });

  it('caps the merged initial feed too', async () => {
    await startWith(Array.from({ length: 250 }, (_, i) => item(250 - i)));
    expect(feed.getSnapshot().items).toHaveLength(FEED_CAP);
    expect(ids()[0]).toBe('e250');
  });

  it('shows reconnecting on a transient error and live again on open', async () => {
    await startWith([]);
    FakeEventSource.last.open();
    FakeEventSource.last.transientError();
    expect(feed.getSnapshot().status).toBe('reconnecting');
    vi.advanceTimersByTime(60_000);
    expect(FakeEventSource.instances).toHaveLength(1);
    FakeEventSource.last.open();
    expect(feed.getSnapshot().status).toBe('live');
  });

  it('reconnects with exponential backoff after a fatal error and refills the gap', async () => {
    await startWith([item(1)]);
    FakeEventSource.last.open();
    const first = FakeEventSource.last;
    first.fatalError();
    expect(first.closed).toBe(true);
    expect(feed.getSnapshot().status).toBe('reconnecting');

    vi.advanceTimersByTime(RECONNECT_BASE_MS - 1);
    expect(FakeEventSource.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeEventSource.instances).toHaveLength(2);
    await ctl.answer([item(2), item(1)]);
    expect(ids()).toEqual(['e2', 'e1']);

    FakeEventSource.last.fatalError();
    vi.advanceTimersByTime(RECONNECT_BASE_MS * 2 - 1);
    expect(FakeEventSource.instances).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(FakeEventSource.instances).toHaveLength(3);
    await ctl.answer([]);

    FakeEventSource.last.open();
    expect(feed.getSnapshot().status).toBe('live');
    FakeEventSource.last.fatalError();
    vi.advanceTimersByTime(RECONNECT_BASE_MS);
    expect(FakeEventSource.instances).toHaveLength(4);
  });

  it('never waits longer than the maximum delay', async () => {
    await startWith([]);
    for (let i = 0; i < 12; i++) {
      FakeEventSource.last.fatalError();
      vi.advanceTimersByTime(RECONNECT_MAX_MS);
      await ctl.answer([]);
    }
    expect(FakeEventSource.instances).toHaveLength(13);
  });

  it('keeps working when the initial REST call fails', async () => {
    feed.start();
    await ctl.fail();
    expect(feed.getSnapshot().loadFailed).toBe(true);
    expect(feed.getSnapshot().loaded).toBe(true);
    FakeEventSource.last.emit('activity', JSON.stringify(item(1)));
    expect(feed.getSnapshot().items).toHaveLength(1);
  });

  it('start is idempotent and stop closes the stream and cancels reconnects', async () => {
    await startWith([]);
    feed.start();
    expect(FakeEventSource.instances).toHaveLength(1);
    FakeEventSource.last.fatalError();
    feed.stop();
    expect(feed.getSnapshot().status).toBe('closed');
    vi.advanceTimersByTime(RECONNECT_MAX_MS * 2);
    expect(FakeEventSource.instances).toHaveLength(1);
    expect(FakeEventSource.last.closed).toBe(true);
  });

  it('ignores a history answer that arrives after stop', async () => {
    feed.start();
    feed.stop();
    await ctl.answer([item(1)]);
    expect(feed.getSnapshot().items).toEqual([]);
  });

  it('orders by time first, then by seq as a BigInt', async () => {
    await startWith([
      item(1, { occurredAt: '2026-11-26T08:00:00Z', seq: '9223372036854775806' }),
      item(2, { occurredAt: '2026-11-26T08:00:00Z', seq: '9223372036854775807' }),
      item(3, { occurredAt: '2026-11-26T07:00:00Z', seq: '99999999999999999999' }),
    ]);
    expect(ids()).toEqual(['e2', 'e1', 'e3']);
  });

  it('uses the REST client by default', async () => {
    vi.useRealTimers();
    const { calls } = mockFetch({ 'GET /api/v1/activity': { body: [item(1)] } });
    vi.stubGlobal('EventSource', FakeEventSource);
    const real = new ActivityFeed();
    real.start();
    await vi.waitFor(() => expect(real.getSnapshot().items).toHaveLength(1));
    expect(calls[0]?.query.get('limit')).toBe('50');
    real.stop();
  });
});

describe('isActivityItem', () => {
  it('accepts a full item and rejects junk', () => {
    expect(isActivityItem(item(1))).toBe(true);
    expect(isActivityItem(null)).toBe(false);
    expect(isActivityItem('x')).toBe(false);
    expect(isActivityItem({})).toBe(false);
  });
});

describe('browserEventSource', () => {
  it('builds a native EventSource for the URL', () => {
    const urls: string[] = [];
    vi.stubGlobal(
      'EventSource',
      class {
        constructor(url: string) {
          urls.push(url);
        }
      },
    );
    browserEventSource('/x');
    expect(urls).toEqual(['/x']);
  });
});
