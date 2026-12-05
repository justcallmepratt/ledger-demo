'use client';

import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { Transfer } from './api/models';

interface ReceiptApi {
  /** The transfer whose receipt is on screen, if any. */
  current: Transfer | null;
  /** Prints a receipt for a posted transfer (a new one replaces the old). */
  print: (t: Transfer) => void;
  tear: () => void;
}

const ReceiptContext = createContext<ReceiptApi | null>(null);

export function ReceiptProvider({ children }: { children: React.ReactNode }) {
  const [current, setCurrent] = useState<Transfer | null>(null);
  const print = useCallback((t: Transfer) => setCurrent(t), []);
  const tear = useCallback(() => setCurrent(null), []);
  const value = useMemo(() => ({ current, print, tear }), [current, print, tear]);
  return <ReceiptContext.Provider value={value}>{children}</ReceiptContext.Provider>;
}

export function useReceipt(): ReceiptApi {
  const ctx = useContext(ReceiptContext);
  if (!ctx) throw new Error('useReceipt needs a ReceiptProvider');
  return ctx;
}
