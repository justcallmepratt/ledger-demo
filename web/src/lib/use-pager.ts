'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Page } from './api/models';
import { ApiProblem } from './api/problem';

export type PagerStatus = 'loading' | 'loaded' | 'error';

export interface Pager<T> {
  items: T[];
  status: PagerStatus;
  loadingMore: boolean;
  error: ApiProblem | null;
  hasMore: boolean;
  isEmpty: boolean;
  refresh: () => void;
  loadMore: () => void;
  /** Removes items locally (e.g. a pending transfer that was just posted). */
  remove: (predicate: (item: T) => boolean) => void;
  /** Puts a new item on top (e.g. an account that was just created). */
  prepend: (item: T) => void;
}

interface Loaded<T> {
  /** Which load this belongs to: `${key}#${generation}`. */
  token: string;
  status: 'loaded' | 'error';
  items: T[];
  cursor: string | null;
  error: ApiProblem | null;
  loadingMore: boolean;
}

/**
 * Keyset pagination: loads the first page whenever `key` changes (or on refresh), appends on
 * loadMore. `fetchPage` may change identity every render; only `key` triggers a reload. While
 * a load for the current key is in flight, status is 'loading' and items are empty.
 */
export function usePager<T>(
  key: string,
  fetchPage: (cursor: string | null, signal: AbortSignal) => Promise<Page<T>>,
): Pager<T> {
  const [generation, setGeneration] = useState(0);
  const [res, setRes] = useState<Loaded<T> | null>(null);
  const fetchRef = useRef(fetchPage);
  const ctrlRef = useRef<AbortController | null>(null);
  const token = `${key}#${generation}`;

  useEffect(() => {
    fetchRef.current = fetchPage;
  });

  useEffect(() => {
    const ctrl = new AbortController();
    ctrlRef.current = ctrl;
    fetchRef.current(null, ctrl.signal).then(
      (page) => {
        if (ctrl.signal.aborted) return;
        setRes({
          token,
          status: 'loaded',
          items: page.items,
          cursor: page.nextCursor,
          error: null,
          loadingMore: false,
        });
      },
      (e: unknown) => {
        if (ctrl.signal.aborted) return;
        setRes({
          token,
          status: 'error',
          items: [],
          cursor: null,
          error: ApiProblem.from(e),
          loadingMore: false,
        });
      },
    );
    return () => ctrl.abort();
  }, [token]);

  const current = res !== null && res.token === token ? res : null;

  const refresh = useCallback(() => setGeneration((g) => g + 1), []);

  const loadMore = useCallback(() => {
    const ctrl = ctrlRef.current;
    if (!current || current.cursor === null || current.loadingMore || !ctrl) return;
    const cursor = current.cursor;
    setRes((r) => (r && r.token === token ? { ...r, loadingMore: true, error: null } : r));
    fetchRef.current(cursor, ctrl.signal).then(
      (page) => {
        if (ctrl.signal.aborted) return;
        setRes((r) =>
          r && r.token === token
            ? {
                ...r,
                items: r.items.concat(page.items),
                cursor: page.nextCursor,
                loadingMore: false,
              }
            : r,
        );
      },
      (e: unknown) => {
        if (ctrl.signal.aborted) return;
        setRes((r) =>
          r && r.token === token ? { ...r, loadingMore: false, error: ApiProblem.from(e) } : r,
        );
      },
    );
  }, [current, token]);

  const remove = useCallback(
    (predicate: (item: T) => boolean) =>
      setRes((r) => (r ? { ...r, items: r.items.filter((x) => !predicate(x)) } : r)),
    [],
  );
  const prepend = useCallback(
    (item: T) => setRes((r) => (r ? { ...r, items: [item, ...r.items] } : r)),
    [],
  );

  const status: PagerStatus = current ? current.status : 'loading';
  const items = current ? current.items : [];
  return {
    items,
    status,
    loadingMore: current?.loadingMore ?? false,
    error: current?.error ?? null,
    hasMore: current !== null && current.cursor !== null,
    isEmpty: status === 'loaded' && items.length === 0,
    refresh,
    loadMore,
    remove,
    prepend,
  };
}
