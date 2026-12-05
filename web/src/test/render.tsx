import { render, type RenderResult } from '@testing-library/react';
import { ActivityFeed } from '@/lib/activity-feed';
import { FeedProvider } from '@/lib/feed';
import { LedgerProvider } from '@/lib/ledgers';
import { ModeProvider } from '@/lib/mode';
import { NoticeProvider } from '@/lib/notices';
import { ReceiptProvider } from '@/lib/receipt';
import { ReconProvider } from '@/lib/recon';
import { FakeEventSource } from './fake-event-source';

export const router = {
  push: vi.fn(),
  replace: vi.fn(),
  back: vi.fn(),
  forward: vi.fn(),
  refresh: vi.fn(),
  prefetch: vi.fn(),
};
export const nav = { pathname: '/', search: new URLSearchParams() };

// next/navigation outside the App Router: a controllable stand-in for every test file.
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => nav.pathname,
  useSearchParams: () => nav.search,
  notFound: () => {
    throw new Error('notFound');
  },
}));

/**
 * Renders inside every app provider. API calls go to whatever mockFetch() set up (an unmocked
 * route answers 404). The live feed uses FakeEventSource, so `FakeEventSource.last` controls it.
 * The reconciliation light does not poll during tests.
 */
export function renderApp(ui: React.ReactElement): RenderResult {
  return render(
    <NoticeProvider>
      <LedgerProvider>
        <ReconProvider pollMs={1e9}>
          <FeedProvider
            create={() =>
              new ActivityFeed({
                recent: async () => [],
                makeSource: (u) => new FakeEventSource(u),
              })
            }
          >
            <ReceiptProvider>
              <ModeProvider>{ui}</ModeProvider>
            </ReceiptProvider>
          </FeedProvider>
        </ReconProvider>
      </LedgerProvider>
    </NoticeProvider>,
  );
}

/** Resets the router stand-in between tests. */
export function resetNav(pathname = '/', search = ''): void {
  nav.pathname = pathname;
  nav.search = new URLSearchParams(search);
  Object.values(router).forEach((fn) => fn.mockReset());
}
