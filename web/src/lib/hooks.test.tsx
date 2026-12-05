import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { mockFetch, USD } from '@/test/fixtures';
import { ApiProblem } from './api/problem';
import { LedgerProvider, useLedgers } from './ledgers';
import { NOTICE_MAX, NOTICE_TTL_MS, NoticeProvider, useNotices } from './notices';
import { usePager } from './use-pager';
import type { Page } from './api/models';

describe('usePager', () => {
  function pages(map: Record<string, Page<number>>) {
    const calls: (string | null)[] = [];
    const fetchPage = (cursor: string | null) => {
      calls.push(cursor);
      const p = map[cursor ?? 'first'];
      return p
        ? Promise.resolve(p)
        : Promise.reject(new ApiProblem({ status: 500, code: 'server_error' }));
    };
    return { calls, fetchPage };
  }

  it('loads the first page, then appends on loadMore until the cursor ends', async () => {
    const { calls, fetchPage } = pages({
      first: { items: [1, 2], nextCursor: 'a' },
      a: { items: [3], nextCursor: null },
    });
    const { result } = renderHook(() => usePager('k', fetchPage));
    expect(result.current.status).toBe('loading');
    await waitFor(() => expect(result.current.status).toBe('loaded'));
    expect(result.current.items).toEqual([1, 2]);
    expect(result.current.hasMore).toBe(true);
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.items).toEqual([1, 2, 3]));
    expect(result.current.hasMore).toBe(false);
    act(() => result.current.loadMore());
    expect(calls).toEqual([null, 'a']);
  });

  it('reports errors, keeps loaded items when a later page fails, and refreshes', async () => {
    const { fetchPage } = pages({ first: { items: [1], nextCursor: 'missing' } });
    const { result } = renderHook(() => usePager('k', fetchPage));
    await waitFor(() => expect(result.current.status).toBe('loaded'));
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.error?.code).toBe('server_error'));
    expect(result.current.items).toEqual([1]);
    expect(result.current.status).toBe('loaded');
    act(() => result.current.refresh());
    expect(result.current.status).toBe('loading');
    await waitFor(() => expect(result.current.status).toBe('loaded'));
    expect(result.current.error).toBeNull();
  });

  it('is empty and in error state as appropriate', async () => {
    const empty = renderHook(() =>
      usePager('k', () => Promise.resolve({ items: [], nextCursor: null })),
    );
    await waitFor(() => expect(empty.result.current.isEmpty).toBe(true));
    const failing = renderHook(() => usePager('k', () => Promise.reject(new Error('x'))));
    await waitFor(() => expect(failing.result.current.status).toBe('error'));
    expect(failing.result.current.error?.code).toBe('unknown_error');
  });

  it('reloads when the key changes and supports local remove/prepend', async () => {
    const { result, rerender } = renderHook(
      ({ k }) => usePager(k, () => Promise.resolve({ items: [k], nextCursor: null })),
      {
        initialProps: { k: 'a' },
      },
    );
    await waitFor(() => expect(result.current.items).toEqual(['a']));
    act(() => result.current.prepend('z'));
    expect(result.current.items).toEqual(['z', 'a']);
    act(() => result.current.remove((x) => x === 'a'));
    expect(result.current.items).toEqual(['z']);
    rerender({ k: 'b' });
    expect(result.current.items).toEqual([]);
    await waitFor(() => expect(result.current.items).toEqual(['b']));
  });
});

describe('notices', () => {
  function Probe() {
    const n = useNotices();
    return (
      <>
        <button onClick={() => n.info('hello')}>info</button>
        <button onClick={() => n.error('boom', 'x')}>error</button>
        <ul>
          {n.notices.map((x) => (
            <li key={x.id}>{`${x.kind}:${x.message}`}</li>
          ))}
        </ul>
      </>
    );
  }

  it('expires info after the TTL, keeps errors, and keeps only the newest few', () => {
    vi.useFakeTimers();
    render(
      <NoticeProvider>
        <Probe />
      </NoticeProvider>,
    );
    act(() => screen.getByText('info').click());
    act(() => screen.getByText('error').click());
    act(() => vi.advanceTimersByTime(NOTICE_TTL_MS));
    expect(screen.queryByText('info:hello')).not.toBeInTheDocument();
    expect(screen.getByText('error:boom')).toBeInTheDocument();
    for (let i = 0; i < NOTICE_MAX + 2; i++) act(() => screen.getByText('error').click());
    expect(screen.getAllByRole('listitem')).toHaveLength(NOTICE_MAX);
  });

  it('throws outside its provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderHook(() => useNotices())).toThrow(/NoticeProvider/);
  });
});

describe('ledgers', () => {
  it('formats with the ledger scale and falls back for unknown ledgers', async () => {
    mockFetch({ 'GET /api/v1/ledgers': { body: [USD] } });
    const { result } = renderHook(() => useLedgers(), { wrapper: LedgerProvider });
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.format('1050', 840)).toBe('$10.50');
    expect(result.current.format('5', 999)).toBe('5 (ledger 999)');
    expect(result.current.get(840)).toEqual(USD);
  });

  it('exposes the load error and retries on reload', async () => {
    let fail = true;
    mockFetch({ 'GET /api/v1/ledgers': () => (fail ? { status: 503 } : { body: [USD] }) });
    const { result } = renderHook(() => useLedgers(), { wrapper: LedgerProvider });
    await waitFor(() => expect(result.current.error?.code).toBe('server_error'));
    fail = false;
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.error).toBeNull();
  });
});
