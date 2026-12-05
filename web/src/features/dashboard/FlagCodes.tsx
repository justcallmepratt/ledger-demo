import type { AccountFlags } from '@/lib/api/models';

/** Bracketed flag codes, in display order, with the words they stand for. */
export const FLAG_CODES: readonly { key: keyof AccountFlags; code: string; meaning: string }[] = [
  { key: 'debitsMustNotExceedCredits', code: '[DR≤CR]', meaning: 'Debits must not exceed credits' },
  { key: 'creditsMustNotExceedDebits', code: '[CR≤DR]', meaning: 'Credits must not exceed debits' },
  { key: 'history', code: '[HIST]', meaning: 'Balance history kept' },
  { key: 'closed', code: '[CLOSED]', meaning: 'Closed' },
];

/**
 * An account's flags as terminal codes such as [DR≤CR] [HIST]. Each code carries its meaning as
 * a tooltip for sighted users and as hidden text for screen readers, so it is never cryptic.
 */
export function FlagCodes({ flags }: { flags: AccountFlags }) {
  const active = FLAG_CODES.filter((f) => flags[f.key]);
  if (active.length === 0) {
    return (
      <span className="muted">
        <span aria-hidden="true">—</span>
        <span className="visually-hidden">No flags</span>
      </span>
    );
  }
  return (
    <span style={{ whiteSpace: 'nowrap' }}>
      {active.map((f, i) => (
        <span key={f.key} title={f.meaning}>
          {i > 0 ? ' ' : null}
          <span aria-hidden="true">{f.code}</span>
          <span className="visually-hidden">
            {f.meaning}
            {i < active.length - 1 ? ',' : ''}
          </span>
        </span>
      ))}
    </span>
  );
}

/** The key to the codes, shown under the accounts grid. */
export function FlagLegend() {
  return (
    <p className="muted" style={{ margin: 0 }}>
      Flags:{' '}
      {FLAG_CODES.map((f, i) => (
        <span key={f.key}>
          {i > 0 ? ' · ' : null}
          {f.code} {f.meaning.toLowerCase()}
        </span>
      ))}
      .
    </p>
  );
}
