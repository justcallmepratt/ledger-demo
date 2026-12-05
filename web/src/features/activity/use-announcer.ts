'use client';

import { useEffect, useRef, useState } from 'react';
import type { ActivityItem } from '@/lib/api/models';

/** A screen reader hears about new events at most this often. */
export const ANNOUNCE_EVERY_MS = 5000;

export interface Announcement {
  /** Bumped on every announcement so the live region re-renders even for the same text. */
  n: number;
  text: string;
}

export function newEventsText(count: number): string {
  return `${count} new event${count === 1 ? '' : 's'}`;
}

/**
 * Counts events that arrive after the first load and turns them into one short message
 * ("3 new events"), at most once every ANNOUNCE_EVERY_MS. The first batch after a quiet spell
 * is announced at once; anything arriving inside the window is added up and announced when
 * the window ends. The history present at load is not announced.
 */
export function useNewEventAnnouncer(items: ActivityItem[], loaded: boolean): Announcement | null {
  const [announcement, setAnnouncement] = useState<Announcement | null>(null);
  const seen = useRef<Set<string> | null>(null);
  const pending = useRef(0);
  const lastAt = useRef(Number.NEGATIVE_INFINITY);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!loaded) return;
    const ids = new Set(items.map((i) => i.eventId));
    const before = seen.current;
    seen.current = ids;
    if (before === null) return;
    let fresh = 0;
    for (const id of ids) if (!before.has(id)) fresh++;
    if (fresh === 0) return;
    pending.current += fresh;
    if (timer.current !== null) return;
    const wait = Math.max(0, lastAt.current + ANNOUNCE_EVERY_MS - Date.now());
    timer.current = setTimeout(() => {
      timer.current = null;
      lastAt.current = Date.now();
      const count = pending.current;
      pending.current = 0;
      setAnnouncement((a) => ({ n: (a?.n ?? 0) + 1, text: newEventsText(count) }));
    }, wait);
  }, [items, loaded]);

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  return announcement;
}
