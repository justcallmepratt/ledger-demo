import { useEffect, useState, useSyncExternalStore } from 'react';

/**
 * Counts API requests in flight. Framework-free: `request()` in api/client.ts calls begin/end,
 * and React reads it through useSyncExternalStore (see useInFlight).
 */
let count = 0;
/** Bumped each time the count goes from 0 to 1, so a "busy since" period has an identity. */
let epoch = 0;
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((l) => l());
}

export const inflight = {
  begin(): void {
    if (count === 0) epoch++;
    count++;
    emit();
  },
  end(): void {
    count = Math.max(0, count - 1);
    emit();
  },
  count: (): number => count,
  epoch: (): number => epoch,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

const zero = () => 0;

/** The number of API requests in flight right now. */
export function useInFlight(): number {
  return useSyncExternalStore(inflight.subscribe, inflight.count, zero);
}

/** How long requests must stay in flight before the shell says WAIT (avoids flicker). */
export const WAIT_DELAY_MS = 300;

/** True once requests have been continuously in flight for `delayMs`. */
export function useWaiting(delayMs = WAIT_DELAY_MS): boolean {
  const busy = useInFlight() > 0;
  const busyEpoch = useSyncExternalStore(inflight.subscribe, inflight.epoch, zero);
  const [expired, setExpired] = useState(-1);
  useEffect(() => {
    if (!busy) return;
    const t = setTimeout(() => setExpired(busyEpoch), delayMs);
    return () => clearTimeout(t);
  }, [busy, busyEpoch, delayMs]);
  return busy && expired === busyEpoch;
}
