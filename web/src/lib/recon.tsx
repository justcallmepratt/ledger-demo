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
import { api } from './api/client';
import type { Reconciliation } from './api/models';
import { ApiProblem } from './api/problem';

/** How often the header light re-checks the books. */
export const RECON_POLL_MS = 60_000;

interface ReconApi {
  result: Reconciliation | null;
  checking: boolean;
  error: ApiProblem | null;
  check: () => void;
}

const ReconContext = createContext<ReconApi | null>(null);

export function ReconProvider({
  children,
  pollMs = RECON_POLL_MS,
}: {
  children: React.ReactNode;
  pollMs?: number;
}) {
  const [result, setResult] = useState<Reconciliation | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<ApiProblem | null>(null);
  const alive = useRef(true);

  /** Fetches the report; state changes only in the callbacks. */
  const run = useCallback(() => {
    api.reconciliation().then(
      (r) => {
        if (!alive.current) return;
        setResult(r);
        setError(null);
        setChecking(false);
      },
      (e: unknown) => {
        if (!alive.current) return;
        setError(ApiProblem.from(e));
        setChecking(false);
      },
    );
  }, []);

  const check = useCallback(() => {
    setChecking(true);
    run();
  }, [run]);

  useEffect(() => {
    alive.current = true;
    run();
    const t = setInterval(run, pollMs);
    return () => {
      alive.current = false;
      clearInterval(t);
    };
  }, [run, pollMs]);

  const value = useMemo(
    () => ({ result, checking, error, check }),
    [result, checking, error, check],
  );
  return <ReconContext.Provider value={value}>{children}</ReconContext.Provider>;
}

export function useRecon(): ReconApi {
  const ctx = useContext(ReconContext);
  if (!ctx) throw new Error('useRecon needs a ReconProvider');
  return ctx;
}
