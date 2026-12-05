'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

export type NoticeKind = 'success' | 'info' | 'error';

export interface Notice {
  id: number;
  kind: NoticeKind;
  message: string;
  /** Raw result code, shown in monospace next to the message. */
  code?: string;
}

/** How long success and info notices stay up. Errors stay until dismissed. */
export const NOTICE_TTL_MS = 8000;
export const NOTICE_MAX = 3;

interface NoticeApi {
  notices: Notice[];
  success: (message: string, code?: string) => number;
  info: (message: string, code?: string) => number;
  error: (message: string, code?: string) => number;
  dismiss: (id: number) => void;
}

const NoticeContext = createContext<NoticeApi | null>(null);

/** The message line: the newest few notices, shown in one fixed place above the status bar. */
export function NoticeProvider({ children }: { children: React.ReactNode }) {
  const [notices, setNotices] = useState<Notice[]>([]);
  const nextId = useRef(1);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    const t = timers.current.get(id);
    if (t !== undefined) clearTimeout(t);
    timers.current.delete(id);
    setNotices((all) => all.filter((n) => n.id !== id));
  }, []);

  const push = useCallback(
    (kind: NoticeKind, message: string, code?: string) => {
      const id = nextId.current++;
      setNotices((all) => [...all, { id, kind, message, code }].slice(-NOTICE_MAX));
      if (kind !== 'error')
        timers.current.set(
          id,
          setTimeout(() => dismiss(id), NOTICE_TTL_MS),
        );
      return id;
    },
    [dismiss],
  );

  useEffect(() => {
    const map = timers.current;
    return () => map.forEach((t) => clearTimeout(t));
  }, []);

  const value = useMemo<NoticeApi>(
    () => ({
      notices,
      success: (m, c) => push('success', m, c),
      info: (m, c) => push('info', m, c),
      error: (m, c) => push('error', m, c),
      dismiss,
    }),
    [notices, push, dismiss],
  );
  return <NoticeContext.Provider value={value}>{children}</NoticeContext.Provider>;
}

export function useNotices(): NoticeApi {
  const ctx = useContext(NoticeContext);
  if (!ctx) throw new Error('useNotices needs a NoticeProvider');
  return ctx;
}
