'use client';

import { useFeed } from '@/lib/feed';
import { useWaiting } from '@/lib/inflight';
import { useIsEditing } from '@/lib/mode';
import { useNotices } from '@/lib/notices';
import { useRecon } from '@/lib/recon';
import s from './ModeIndicator.module.css';

export type SystemMode = 'READY' | 'WAIT' | 'EDIT' | 'ERR';

/**
 * Spreadsheet-style mode cell: READY, WAIT (requests in flight for a moment), EDIT (a form has
 * unsaved edits) or ERR (the newest notice is an error). Flags: SSE (live feed) and RECON.
 * Not a live region: the message line already announces what changed.
 */
export function ModeIndicator() {
  const { notices } = useNotices();
  const waiting = useWaiting();
  const editing = useIsEditing();
  const { status } = useFeed();
  const { result } = useRecon();

  const latest = notices[notices.length - 1];
  const mode: SystemMode =
    latest?.kind === 'error' ? 'ERR' : waiting ? 'WAIT' : editing ? 'EDIT' : 'READY';
  const live = status === 'live';
  const recon = result === null ? 'unknown' : result.balanced ? 'balanced' : 'mismatch';

  return (
    <div className={s.mode} role="group" aria-label={`System mode: ${mode}`}>
      <span className={s.cell} data-mode={mode}>
        {mode}
      </span>
      <span className={s.flag} data-on={live}>
        SSE
        <span aria-hidden="true">{live ? ' ●' : ' ✕'}</span>
        <span className="visually-hidden">{live ? ' connected' : ' not connected'}</span>
      </span>
      <span className={s.flag} data-state={recon}>
        RECON
        <span aria-hidden="true">
          {recon === 'balanced' ? ' ●' : recon === 'mismatch' ? ' ✕' : ' …'}
        </span>
        <span className="visually-hidden">
          {recon === 'balanced'
            ? ' balanced'
            : recon === 'mismatch'
              ? ' mismatched'
              : ' not checked'}
        </span>
      </span>
    </div>
  );
}
