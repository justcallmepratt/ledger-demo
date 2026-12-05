import type { AccountFlags } from '@/lib/api/models';

const FLAGS: readonly (readonly [keyof AccountFlags, string, string])[] = [
  ['debitsMustNotExceedCredits', 'D≤C', 'Debits must not exceed credits'],
  ['creditsMustNotExceedDebits', 'C≤D', 'Credits must not exceed debits'],
  ['history', 'HIST', 'Balance history kept'],
  ['closed', 'CLOSED', 'Closed'],
];

/** The set flags of an account as bracketed codes, e.g. "[D≤C] [HIST]", each with its full name. */
export function FlagCodes({ flags }: { flags: AccountFlags }) {
  const set = FLAGS.filter(([key]) => flags[key]);
  if (set.length === 0) return <span className="muted">[NONE] No flags</span>;
  return (
    <span>
      {set.map(([key, code, name], i) => (
        <span key={key} title={name}>
          {i > 0 ? ' ' : null}
          <span aria-hidden="true">[{code}]</span>
          <span className="visually-hidden">
            {name}
            {i < set.length - 1 ? ',' : ''}
          </span>
        </span>
      ))}
    </span>
  );
}
