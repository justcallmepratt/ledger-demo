import type { Transfer } from '@/lib/api/models';

export type Tone = 'good' | 'neutral' | 'muted' | 'bad';

export interface Status {
  tone: Tone;
  glyph: string;
  word: string;
}

/**
 * A state shown with a glyph and a word as well as colour:
 * good = cyan ▲/●, neutral = amber ◆, muted = label ○, bad = reverse video ✕.
 */
export function StatusTag({ status }: { status: Status }) {
  return (
    <span className={`tag tag--${status.tone}`}>
      <span aria-hidden="true">{status.glyph}</span>
      {status.word}
    </span>
  );
}

export const REJECTED: Status = { tone: 'bad', glyph: '✕', word: 'Rejected' };

/** The display state of a stored transfer. */
export function transferStatus(t: Transfer): Status {
  if (t.flags.postPendingTransfer) return { tone: 'good', glyph: '▲', word: 'Post' };
  if (t.flags.voidPendingTransfer) return { tone: 'muted', glyph: '▼', word: 'Void' };
  if (t.flags.pending) {
    switch (t.pendingStatus) {
      case 'POSTED':
        return { tone: 'good', glyph: '●', word: 'Posted' };
      case 'VOIDED':
        return { tone: 'muted', glyph: '○', word: 'Voided' };
      case 'EXPIRED':
        return { tone: 'muted', glyph: '○', word: 'Expired' };
      default:
        return { tone: 'neutral', glyph: '◆', word: 'Pending' };
    }
  }
  return { tone: 'good', glyph: '●', word: 'Posted' };
}
