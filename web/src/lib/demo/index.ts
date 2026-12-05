/**
 * In-browser demo backend (no server). See README.md in this folder.
 *
 * Wire it in once, before the first API call, e.g. `if (DEMO_MODE) installDemo();`.
 */
import { DemoEventSource } from './demo-event-source';
import { demoFetch, setPassthroughFetch } from './demo-fetch';

/** True when the build sets NEXT_PUBLIC_LEDGER_DEMO=1 (inlined by Next at build time). */
export const DEMO_MODE = process.env.NEXT_PUBLIC_LEDGER_DEMO === '1';

export { demoFetch } from './demo-fetch';
export { DemoEventSource, demoEventSourceFactory } from './demo-event-source';
export { configureDemo, resetDemo, flushPersist, STORAGE_KEY } from './runtime';

let installed = false;

/**
 * Routes the global `fetch` for `/api/v1/...` and `EventSource` to the demo backend. Other
 * URLs still reach the network through the original fetch. Browser only; idempotent.
 */
export function installDemo(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  const original = globalThis.fetch.bind(globalThis);
  setPassthroughFetch(original);
  globalThis.fetch = demoFetch;
  (globalThis as { EventSource: unknown }).EventSource = DemoEventSource;
}
