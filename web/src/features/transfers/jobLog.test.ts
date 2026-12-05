import { describe, expect, it } from 'vitest';
import type { BatchItemResult } from './batch';
import {
  appliedCount,
  formatReturnCode,
  jobHeader,
  jobSummary,
  lineLabel,
  maxReturnCode,
  problemReturnCode,
  returnCode,
} from './jobLog';

const item = (index: number, code: string): BatchItemResult => ({
  index,
  id: `id-${index}`,
  code,
  transfer: null,
  detail: null,
});

describe('returnCode', () => {
  it('is 0 for a posted or already-recorded line', () => {
    expect(returnCode('created')).toBe(0);
    expect(returnCode('exists')).toBe(0);
  });

  it('is 4 for a line rolled back because another line failed', () => {
    expect(returnCode('linked_event_failed')).toBe(4);
  });

  it("is 8 for the line's own rejection", () => {
    expect(returnCode('exceeds_credits')).toBe(8);
    expect(returnCode('debit_account_not_found')).toBe(8);
    expect(returnCode('some_future_code')).toBe(8);
  });

  it('is 12 for a network or server failure', () => {
    expect(returnCode('network_error')).toBe(12);
    expect(returnCode('server_error')).toBe(12);
    expect(returnCode('unknown_error')).toBe(12);
  });
});

describe('problemReturnCode', () => {
  it('is 12 when the request may succeed if repeated', () => {
    expect(problemReturnCode({ code: 'internal_error', retryable: true })).toBe(12);
    expect(problemReturnCode({ code: 'network_error', retryable: false })).toBe(12);
  });

  it('is 8 for a request refused as a whole', () => {
    expect(problemReturnCode({ code: 'invalid_request', retryable: false })).toBe(8);
  });
});

describe('formatting', () => {
  it('pads return codes and line numbers', () => {
    expect(formatReturnCode(0)).toBe('RC=0000');
    expect(formatReturnCode(4)).toBe('RC=0004');
    expect(formatReturnCode(12)).toBe('RC=0012');
    expect(lineLabel(0)).toBe('LINE 01');
    expect(lineLabel(9)).toBe('LINE 10');
  });

  it('picks the highest return code', () => {
    expect(maxReturnCode([])).toBe(0);
    expect(maxReturnCode([4, 8, 4, 0])).toBe(8);
  });

  it('writes the job header in UTC', () => {
    expect(jobHeader(new Date('2026-12-04T23:41:07Z'), 4)).toBe(
      'JOB LEDGER.BASKET  SUBMITTED 23:41:07 UTC  4 LINES  LINKED',
    );
    expect(jobHeader(new Date('2026-12-04T00:00:09Z'), 1)).toContain('09 UTC  1 LINE  LINKED');
  });
});

describe('jobSummary', () => {
  it('reports every line applied on success', () => {
    const results = [item(0, 'created'), item(1, 'exists')];
    expect(appliedCount(results)).toBe(2);
    expect(jobSummary({ results })).toBe('JOB ENDED — 2 OF 2 APPLIED');
  });

  it('reports nothing applied when one line fails', () => {
    const results = [
      item(0, 'linked_event_failed'),
      item(1, 'exceeds_credits'),
      item(2, 'linked_event_failed'),
      item(3, 'linked_event_failed'),
    ];
    expect(jobSummary({ results })).toBe('JOB ENDED — 0 OF 4 APPLIED (ALL OR NOTHING)');
  });

  it('distinguishes no reply from a refused request', () => {
    expect(jobSummary({ failedRc: 12, total: 3 })).toBe(
      'JOB ABENDED — NO REPLY, 0 OF 3 CONFIRMED (RETRY IS SAFE)',
    );
    expect(jobSummary({ failedRc: 8, total: 3 })).toBe(
      'JOB ENDED — 0 OF 3 APPLIED (REQUEST REFUSED)',
    );
  });
});
