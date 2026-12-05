import { CLIENT_CODES } from '@/lib/api/problem';
import { isBatchSuccess, type BatchItemResult } from './batch';

/**
 * Return codes for the basket job log, in the style of a batch job's condition codes:
 * 0 posted, 4 rolled back because another line of the linked chain failed, 8 the line's
 * own rejection, 12 no usable reply (network or server failure).
 */
export type ReturnCode = 0 | 4 | 8 | 12;

const NO_REPLY_CODES: ReadonlySet<string> = new Set(Object.values(CLIENT_CODES));

/** The return code for one batch item code (`created`, `exceeds_credits`, …). */
export function returnCode(code: string): ReturnCode {
  if (isBatchSuccess(code)) return 0;
  if (code === 'linked_event_failed') return 4;
  if (NO_REPLY_CODES.has(code)) return 12;
  return 8;
}

/** The return code when the whole request failed: 12 when a retry may succeed, else 8. */
export function problemReturnCode(problem: { code: string; retryable: boolean }): ReturnCode {
  return problem.retryable || NO_REPLY_CODES.has(problem.code) ? 12 : 8;
}

/** "RC=0004". */
export function formatReturnCode(rc: ReturnCode): string {
  return `RC=${rc.toString().padStart(4, '0')}`;
}

/** "LINE 03" for the zero-based index 2. */
export function lineLabel(index: number): string {
  return `LINE ${(index + 1).toString().padStart(2, '0')}`;
}

/** The highest return code of the job (0 for an empty job). */
export function maxReturnCode(codes: readonly ReturnCode[]): ReturnCode {
  return codes.reduce<ReturnCode>((max, rc) => (rc > max ? rc : max), 0);
}

const clock = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
  timeZone: 'UTC',
});

/** "JOB LEDGER.BASKET  SUBMITTED 23:41:07 UTC  4 LINES  LINKED". */
export function jobHeader(submittedAt: Date, lineCount: number): string {
  const time = Number.isNaN(submittedAt.getTime()) ? '--:--:--' : clock.format(submittedAt);
  return `JOB LEDGER.BASKET  SUBMITTED ${time} UTC  ${lineCount} LINE${lineCount === 1 ? '' : 'S'}  LINKED`;
}

/** How many items were applied (posted now or already on file). */
export function appliedCount(results: readonly BatchItemResult[]): number {
  return results.filter((r) => isBatchSuccess(r.code)).length;
}

/**
 * The closing line. With item results: "JOB ENDED — 4 OF 4 APPLIED" or
 * "JOB ENDED — 0 OF 4 APPLIED (ALL OR NOTHING)". Without (request failed): either no reply
 * was received (RC 12, outcome not confirmed) or the request was refused as a whole.
 */
export function jobSummary(
  outcome: { results: readonly BatchItemResult[] } | { failedRc: ReturnCode; total: number },
): string {
  if ('results' in outcome) {
    const total = outcome.results.length;
    const applied = appliedCount(outcome.results);
    return applied === total
      ? `JOB ENDED — ${applied} OF ${total} APPLIED`
      : `JOB ENDED — ${applied} OF ${total} APPLIED (ALL OR NOTHING)`;
  }
  return outcome.failedRc === 12
    ? `JOB ABENDED — NO REPLY, 0 OF ${outcome.total} CONFIRMED (RETRY IS SAFE)`
    : `JOB ENDED — 0 OF ${outcome.total} APPLIED (REQUEST REFUSED)`;
}
