import { act, render, screen, within } from '@testing-library/react';
import { ActivityFeed, FEED_CAP } from '@/lib/activity-feed';
import type { ActivityItem } from '@/lib/api/models';
import { FeedProvider } from '@/lib/feed';
import { LedgerProvider } from '@/lib/ledgers';
import { expectNoA11yViolations } from '@/test/axe';
import { FakeEventSource } from '@/test/fake-event-source';
import { USD, mockFetch } from '@/test/fixtures';
import { renderApp, resetNav } from '@/test/render';
import { ActivityScreen, eventStatus } from './ActivityScreen';
import { ANNOUNCE_EVERY_MS, newEventsText } from './use-announcer';

const ACCOUNT = '11111111-1111-4111-8111-111111111111';

function item(n: number, over: Partial<ActivityItem> = {}): ActivityItem {
  return {
    eventId: `e${n}`,
    type: 'transfer.created',
    seq: String(n),
    transferId: '33333333-3333-4333-8333-333333333333',
    accountId: null,
    amount: '1050',
    ledger: 840,
    occurredAt: new Date(Date.UTC(2026, 10, 26, 8, 0, 0) + n * 1000).toISOString(),
    summary: `Alice paid Bob (${n})`,
    ...over,
  };
}

/** Lets pending promises (ledgers, history) settle. */
async function settle() {
  await act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });
}

/** Renders with the app's providers; `history` is what GET /activity returns (or a failure). */
async function open(history: ActivityItem[] | 'error' = []) {
  mockFetch({ 'GET /api/v1/ledgers': { body: [USD] } });
  const ui = <ActivityScreen />;
  const view =
    history.length === 0
      ? renderApp(ui)
      : render(
          <LedgerProvider>
            <FeedProvider
              create={() =>
                new ActivityFeed({
                  recent: () =>
                    history === 'error'
                      ? Promise.reject(new Error('down'))
                      : Promise.resolve(history),
                  makeSource: (u) => new FakeEventSource(u),
                })
              }
            >
              {ui}
            </FeedProvider>
          </LedgerProvider>,
        );
  await settle();
  return view;
}

function emit(...items: ActivityItem[]) {
  act(() => {
    for (const i of items) FakeEventSource.last.emit('activity', JSON.stringify(i));
  });
}

function rows(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('tbody tr'));
}

/** The throttled, visually hidden announcer (the other status is the connection line). */
function announcer(): HTMLElement {
  const el = document.querySelector<HTMLElement>('.visually-hidden[aria-live="polite"]');
  if (!el) throw new Error('no announcer');
  return el;
}

beforeEach(() => {
  resetNav('/activity');
  FakeEventSource.reset();
});

describe('ActivityScreen', () => {
  it('has no detectable accessibility violations with a live log', async () => {
    const { container } = await open([item(2), item(1, { accountId: ACCOUNT })]);
    act(() => FakeEventSource.last.open());
    await expectNoA11yViolations(container);
  });

  it('has no accessibility violations while loading, empty or failing', async () => {
    mockFetch({ 'GET /api/v1/ledgers': { body: [USD] } });
    const loading = render(
      <LedgerProvider>
        <FeedProvider
          create={() =>
            new ActivityFeed({
              recent: () => new Promise<ActivityItem[]>(() => {}),
              makeSource: (u) => new FakeEventSource(u),
            })
          }
        >
          <ActivityScreen />
        </FeedProvider>
      </LedgerProvider>,
    );
    expect(screen.getByText(/Loading activity/)).toBeInTheDocument();
    await expectNoA11yViolations(loading.container);
    loading.unmount();

    const empty = await open([]);
    expect(screen.getByText(/No activity yet/)).toBeInTheDocument();
    await expectNoA11yViolations(empty.container);
    empty.unmount();

    const failed = await open('error');
    expect(screen.getByRole('alert')).toHaveTextContent('Recent history could not be loaded');
    await expectNoA11yViolations(failed.container);
  });

  it('uses the shared feed and opens no second EventSource', async () => {
    await open([]);
    expect(FakeEventSource.instances).toHaveLength(1);
    expect(FakeEventSource.last.url).toBe('/api/v1/activity/stream');
  });

  it('shows the history, then live events on top, with glyph + word, amount and time', async () => {
    await open([item(2), item(1)]);
    expect(rows()).toHaveLength(2);
    emit(item(3, { type: 'transfer.posted' }));
    const all = rows();
    expect(all).toHaveLength(3);
    const top = all[0] as HTMLElement;
    expect(top).toHaveTextContent('Alice paid Bob (3)');
    expect(top).toHaveTextContent('▲Posted');
    expect(within(top).getByText('$10.50').closest('td')).toHaveClass('num');
    expect(top).toHaveTextContent('26 Nov 2026, 08:00:03');
    expect(top).toHaveTextContent('Transfer 33333333');
  });

  it('links to the account when the event has one, and shows a dash without an amount', async () => {
    await open([
      item(1, { accountId: ACCOUNT, transferId: null, type: 'account.created', amount: null }),
    ]);
    const r = rows()[0] as HTMLElement;
    expect(within(r).getByRole('link', { name: 'Account 11111111' })).toHaveAttribute(
      'href',
      `/accounts/${ACCOUNT}`,
    );
    expect(r).toHaveTextContent('+Account');
    expect(r).toHaveTextContent('—');
    expect(r).not.toHaveTextContent('$');
  });

  it('keeps at most 200 events, newest first', async () => {
    await open([]);
    const burst: ActivityItem[] = [];
    for (let n = 1; n <= FEED_CAP + 20; n++) burst.push(item(n));
    emit(...burst);
    expect(rows()).toHaveLength(FEED_CAP);
    expect(rows()[0]).toHaveTextContent(`(${FEED_CAP + 20})`);
  });

  it('shows the connection status as glyph and word in a status line', async () => {
    await open([]);
    const status = document.querySelector('.conn[role="status"]') as HTMLElement;
    expect(status).toHaveTextContent('◇ Feed: Connecting');
    act(() => FakeEventSource.last.open());
    expect(status).toHaveTextContent('● Feed: Live');
    expect(status).toHaveAttribute('data-status', 'live');
    act(() => FakeEventSource.last.transientError());
    expect(status).toHaveTextContent('◆ Feed: Reconnecting');
    act(() => FakeEventSource.last.open());
    expect(status).toHaveTextContent('Live');
  });

  it('reconnects after the connection is lost for good and refills the log', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let calls = 0;
    mockFetch({ 'GET /api/v1/ledgers': { body: [USD] } });
    render(
      <LedgerProvider>
        <FeedProvider
          create={() =>
            new ActivityFeed({
              recent: async () => (++calls === 1 ? [item(1)] : [item(2), item(1)]),
              makeSource: (u) => new FakeEventSource(u),
            })
          }
        >
          <ActivityScreen />
        </FeedProvider>
      </LedgerProvider>,
    );
    await settle();
    act(() => {
      FakeEventSource.last.open();
      FakeEventSource.last.fatalError();
    });
    expect(screen.getByText(/Feed: Reconnecting/)).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(FakeEventSource.instances).toHaveLength(2);
    await settle();
    act(() => FakeEventSource.last.open());
    expect(screen.getByText(/Feed: Live/)).toBeInTheDocument();
    expect(rows()).toHaveLength(2);
  });

  it('warns when the recent history could not be loaded but keeps streaming', async () => {
    await open('error');
    expect(screen.getByRole('alert')).toHaveTextContent('New events still arrive live');
    emit(item(1));
    expect(rows()).toHaveLength(1);
  });

  describe('screen reader announcements', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
      vi.setSystemTime(Date.UTC(2026, 10, 26, 9, 0, 0));
    });

    function advance(ms: number) {
      act(() => {
        vi.advanceTimersByTime(ms);
      });
    }

    it('does not announce the history present at load, nor put the log in a live region', async () => {
      await open([item(2), item(1)]);
      advance(ANNOUNCE_EVERY_MS * 2);
      expect(announcer()).toHaveTextContent('');
      expect(document.querySelector('table')?.closest('[aria-live]')).toBeNull();
    });

    it('announces new events in one message, at most once every 5 seconds', async () => {
      await open([item(1)]);
      emit(item(2));
      advance(0);
      expect(announcer()).toHaveTextContent('1 new event');

      emit(item(3));
      emit(item(4), item(5));
      advance(ANNOUNCE_EVERY_MS - 1);
      expect(announcer()).toHaveTextContent('1 new event');
      advance(1);
      expect(announcer()).toHaveTextContent('3 new events');

      // Quiet for longer than the window: the next event is announced at once.
      advance(ANNOUNCE_EVERY_MS * 2);
      emit(item(6));
      advance(0);
      expect(announcer()).toHaveTextContent('1 new event');
    });

    it('re-renders the message node even when the text repeats', async () => {
      await open([item(1)]);
      emit(item(2));
      advance(0);
      const first = announcer().firstElementChild;
      emit(item(3));
      advance(ANNOUNCE_EVERY_MS);
      expect(announcer()).toHaveTextContent('1 new event');
      expect(announcer().firstElementChild).not.toBe(first);
    });

    it('stops its timer when unmounted', async () => {
      const { unmount } = await open([item(1)]);
      emit(item(2));
      advance(0);
      emit(item(3));
      unmount();
      expect(vi.getTimerCount()).toBe(0);
    });
  });
});

describe('helpers', () => {
  it('words the announcement', () => {
    expect(newEventsText(1)).toBe('1 new event');
    expect(newEventsText(4)).toBe('4 new events');
  });

  it('gives every event type a glyph and a word, and passes unknown types through', () => {
    expect(eventStatus('transfer.voided')).toEqual({ tone: 'muted', glyph: '▼', word: 'Voided' });
    expect(eventStatus('transfer.expired').word).toBe('Expired');
    expect(eventStatus('something.new').word).toBe('something.new');
  });
});
