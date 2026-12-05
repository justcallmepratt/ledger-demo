'use client';

import Link from 'next/link';
import { Loading } from '@/components/Loading';
import { Money } from '@/components/Money';
import { Pane } from '@/components/Pane';
import { StatusTag, type Status } from '@/components/StatusTag';
import { FEED_CAP, type ConnectionStatus } from '@/lib/activity-feed';
import type { ActivityItem } from '@/lib/api/models';
import { useFeed } from '@/lib/feed';
import { shortId } from '@/lib/ids';
import { formatTimestamp } from '@/lib/time';
import { useNewEventAnnouncer } from './use-announcer';

const CONNECTION: Record<ConnectionStatus, { glyph: string; word: string }> = {
  connecting: { glyph: '◇', word: 'Connecting' },
  live: { glyph: '●', word: 'Live' },
  reconnecting: { glyph: '◆', word: 'Reconnecting' },
  closed: { glyph: '✕', word: 'Offline' },
};

const EVENT: Record<string, Status> = {
  'transfer.created': { tone: 'neutral', glyph: '●', word: 'Created' },
  'transfer.posted': { tone: 'good', glyph: '▲', word: 'Posted' },
  'transfer.voided': { tone: 'muted', glyph: '▼', word: 'Voided' },
  'transfer.expired': { tone: 'muted', glyph: '○', word: 'Expired' },
  'account.created': { tone: 'neutral', glyph: '+', word: 'Account' },
};

export function eventStatus(type: string): Status {
  return EVENT[type] ?? { tone: 'muted', glyph: '·', word: type };
}

/**
 * The full activity log, read from the app-wide live feed (the same SSE connection as the
 * ticker). New rows go on top silently; a screen reader hears "n new events" at most once
 * every five seconds.
 */
export function ActivityScreen() {
  const { items, status, loaded, loadFailed } = useFeed();
  const announcement = useNewEventAnnouncer(items, loaded);
  const conn = CONNECTION[status];

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Live activity</h1>
          <p>Newest first. Last {FEED_CAP} events.</p>
        </div>
        <p className="conn" data-status={status} role="status">
          <span aria-hidden="true">{conn.glyph} </span>
          Feed: {conn.word}
        </p>
      </div>

      <div className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
        {announcement ? <span key={announcement.n}>{announcement.text}</span> : null}
      </div>

      <Pane title="Activity log" bodyless>
        {loadFailed ? (
          <div className="pane__body">
            <p className="problem" role="alert" style={{ margin: 0 }}>
              <span aria-hidden="true">✕ </span>
              Recent history could not be loaded. New events still arrive live.
            </p>
          </div>
        ) : null}
        {!loaded ? (
          <Loading what="activity" />
        ) : items.length === 0 ? (
          <p className="state">No activity yet. Events appear here the moment they happen.</p>
        ) : (
          <div
            className="table-wrap"
            tabIndex={0}
            role="region"
            aria-label="Activity log table, scrollable"
          >
            <table className="data" data-perf="activity">
              <caption className="visually-hidden">Activity log, newest first</caption>
              <thead>
                <tr>
                  <th scope="col">Time UTC</th>
                  <th scope="col">Event</th>
                  <th scope="col">Summary</th>
                  <th scope="col" className="num">
                    Amount
                  </th>
                  <th scope="col">Ref</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <ActivityRow key={item.eventId} item={item} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Pane>
    </>
  );
}

function ActivityRow({ item }: { item: ActivityItem }) {
  return (
    <tr data-event={item.eventId}>
      <td>
        <time dateTime={item.occurredAt}>
          {formatTimestamp(item.occurredAt).replace(/ UTC$/, '')}
        </time>
      </td>
      <td>
        <StatusTag status={eventStatus(item.type)} />
      </td>
      <td>{item.summary}</td>
      <td className="num">
        {item.amount !== null ? (
          <Money minor={item.amount} ledger={item.ledger} />
        ) : (
          <span className="muted">—</span>
        )}
      </td>
      <td>
        {item.transferId ? (
          <span>
            <span className="muted">Transfer </span>
            <code title={item.transferId}>{shortId(item.transferId)}</code>
          </span>
        ) : null}
        {item.transferId && item.accountId ? <br /> : null}
        {item.accountId ? (
          <Link href={`/accounts/${item.accountId}`} title={item.accountId}>
            Account {shortId(item.accountId)}
          </Link>
        ) : null}
      </td>
    </tr>
  );
}
