'use client';

import { useState } from 'react';
import { useFeed } from '@/lib/feed';
import { useLedgers } from '@/lib/ledgers';
import type { ActivityItem } from '@/lib/api/models';

export const TICKER_ITEMS = 12;

const GLYPH: Record<string, string> = {
  'transfer.created': '●',
  'transfer.posted': '▲',
  'transfer.voided': '▼',
  'transfer.expired': '○',
  'account.created': '+',
};

/**
 * The ticker tape: the newest events scrolling across the top. It is decoration for sighted
 * users; the same events are on the Activity page as a list. It is aria-hidden apart from its
 * pause control (WCAG 2.2.2), stops on hover and focus, and does not move under reduced motion.
 */
export function Ticker() {
  const { items } = useFeed();
  const [paused, setPaused] = useState(false);
  const recent = items.slice(0, TICKER_ITEMS);
  return (
    <div className="ticker" data-paused={String(paused)}>
      <span className="ticker__label" aria-hidden="true">
        TAPE
      </span>
      <div className="ticker__window" aria-hidden="true">
        {recent.length === 0 ? (
          <span className="ticker__tape muted">Waiting for activity…</span>
        ) : (
          // Rendered twice so the -50% scroll loops without a gap.
          <ul className="ticker__tape">
            {[...recent, ...recent].map((i, n) => (
              <TapeItem key={`${i.eventId}-${n}`} item={i} />
            ))}
          </ul>
        )}
      </div>
      <div className="ticker__controls">
        <button
          type="button"
          className="key key--small"
          aria-pressed={paused}
          onClick={() => setPaused((p) => !p)}
        >
          {paused ? 'Play tape' : 'Pause tape'}
        </button>
      </div>
    </div>
  );
}

function TapeItem({ item }: { item: ActivityItem }) {
  const { format } = useLedgers();
  return (
    <li>
      <span>{GLYPH[item.type] ?? '·'}</span>
      <span>{item.summary}</span>
      {item.amount !== null ? (
        <span className="num">{format(item.amount, item.ledger)}</span>
      ) : null}
    </li>
  );
}
