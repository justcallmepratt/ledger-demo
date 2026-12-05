'use client';

import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react';

/** How many mounted forms currently hold unsaved edits. */
class DirtyCounter {
  private n = 0;
  private readonly listeners = new Set<() => void>();
  readonly subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  readonly getSnapshot = (): number => this.n;
  readonly hold = (): (() => void) => {
    this.n++;
    this.listeners.forEach((l) => l());
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.n--;
      this.listeners.forEach((l) => l());
    };
  };
}

const ModeContext = createContext<DirtyCounter | null>(null);

/** Tracks whether any form has unsaved edits, for the EDIT mode in the header. */
export function ModeProvider({ children }: { children: React.ReactNode }) {
  const [counter] = useState(() => new DirtyCounter());
  return <ModeContext.Provider value={counter}>{children}</ModeContext.Provider>;
}

/**
 * Call from a form with whether it has unsaved edits: `useEditMode(isDirty)`. While any mounted
 * form passes `true`, the header mode indicator shows EDIT. Unmounting or passing `false`
 * releases it. Safe outside a ModeProvider (does nothing there).
 */
export function useEditMode(dirty: boolean): void {
  const counter = useContext(ModeContext);
  useEffect(() => {
    if (!dirty || !counter) return;
    return counter.hold();
  }, [dirty, counter]);
}

const none = () => () => {};
const zero = () => 0;

/** True while any form has unsaved edits. */
export function useIsEditing(): boolean {
  const counter = useContext(ModeContext);
  const n = useSyncExternalStore(counter?.subscribe ?? none, counter?.getSnapshot ?? zero, zero);
  return n > 0;
}
