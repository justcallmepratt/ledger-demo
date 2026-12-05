'use client';

import { useLedgers } from '@/lib/ledgers';

/** An amount in its ledger's currency, from the exact minor-unit string. */
export function Money({ minor, ledger }: { minor: string; ledger: number }) {
  const { format } = useLedgers();
  return <span className="num">{format(minor, ledger)}</span>;
}
