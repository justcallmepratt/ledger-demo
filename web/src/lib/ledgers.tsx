'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from './api/client';
import type { Ledger } from './api/models';
import { ApiProblem } from './api/problem';
import { formatMinor } from './money';

interface LedgerApi {
  ledgers: Ledger[];
  loaded: boolean;
  error: ApiProblem | null;
  get: (id: number) => Ledger | undefined;
  /** "$10.50" for a known ledger; the raw minor value tagged with the ledger id otherwise. */
  format: (minor: string, ledgerId: number) => string;
  reload: () => void;
}

const LedgerContext = createContext<LedgerApi | null>(null);

/** Loads `GET /ledgers` once for the whole app. */
export function LedgerProvider({ children }: { children: React.ReactNode }) {
  const [ledgers, setLedgers] = useState<Ledger[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<ApiProblem | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    api.ledgers(ctrl.signal).then(
      (list) => {
        setLedgers(list);
        setLoaded(true);
        setError(null);
      },
      (e: unknown) => {
        if (!ctrl.signal.aborted) setError(ApiProblem.from(e));
      },
    );
    return () => ctrl.abort();
  }, [attempt]);

  const byId = useMemo(() => new Map(ledgers.map((l) => [l.id, l])), [ledgers]);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  const value = useMemo<LedgerApi>(
    () => ({
      ledgers,
      loaded,
      error,
      get: (id) => byId.get(id),
      format: (minor, ledgerId) => {
        const l = byId.get(ledgerId);
        return l ? formatMinor(minor, l.assetScale, l.currency) : `${minor} (ledger ${ledgerId})`;
      },
      reload,
    }),
    [ledgers, loaded, error, byId, reload],
  );
  return <LedgerContext.Provider value={value}>{children}</LedgerContext.Provider>;
}

export function useLedgers(): LedgerApi {
  const ctx = useContext(LedgerContext);
  if (!ctx) throw new Error('useLedgers needs a LedgerProvider');
  return ctx;
}
