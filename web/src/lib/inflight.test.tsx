import { act, renderHook } from '@testing-library/react';
import { inflight, useInFlight, useWaiting, WAIT_DELAY_MS } from './inflight';

describe('inflight', () => {
  it('counts requests and says WAIT only after the delay', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => ({ n: useInFlight(), waiting: useWaiting() }));
    expect(result.current).toEqual({ n: 0, waiting: false });
    act(() => inflight.begin());
    expect(result.current).toEqual({ n: 1, waiting: false });
    act(() => vi.advanceTimersByTime(WAIT_DELAY_MS - 1));
    expect(result.current.waiting).toBe(false);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.waiting).toBe(true);
    act(() => inflight.end());
    expect(result.current).toEqual({ n: 0, waiting: false });
  });

  it('does not flicker for a short request', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useWaiting());
    act(() => inflight.begin());
    act(() => vi.advanceTimersByTime(100));
    act(() => inflight.end());
    act(() => inflight.begin());
    act(() => vi.advanceTimersByTime(250));
    expect(result.current).toBe(false);
    act(() => inflight.end());
  });
});
