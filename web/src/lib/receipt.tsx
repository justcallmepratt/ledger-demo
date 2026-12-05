'use client';

import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { Transfer } from './api/models';

/** Optional account names for the receipt's T-accounts. Ids are shown when a name is missing. */
export interface ReceiptNames {
  debit?: string;
  credit?: string;
}

interface ReceiptApi {
  /** The transfer whose receipt is on screen, if any. */
  current: Transfer | null;
  /** Account names given with the current transfer, if the caller knew them. */
  names: ReceiptNames;
  /** Prints a receipt for a posted transfer (a new one replaces the old). */
  print: (t: Transfer, names?: ReceiptNames) => void;
  tear: () => void;
}

const ReceiptContext = createContext<ReceiptApi | null>(null);

const NO_NAMES: ReceiptNames = {};

interface Printed {
  transfer: Transfer;
  names: ReceiptNames;
}

export function ReceiptProvider({ children }: { children: React.ReactNode }) {
  const [printed, setPrinted] = useState<Printed | null>(null);
  const print = useCallback(
    (t: Transfer, names: ReceiptNames = NO_NAMES) => setPrinted({ transfer: t, names }),
    [],
  );
  const tear = useCallback(() => setPrinted(null), []);
  const value = useMemo(
    () => ({
      current: printed?.transfer ?? null,
      names: printed?.names ?? NO_NAMES,
      print,
      tear,
    }),
    [printed, print, tear],
  );
  return <ReceiptContext.Provider value={value}>{children}</ReceiptContext.Provider>;
}

export function useReceipt(): ReceiptApi {
  const ctx = useContext(ReceiptContext);
  if (!ctx) throw new Error('useReceipt needs a ReceiptProvider');
  return ctx;
}
