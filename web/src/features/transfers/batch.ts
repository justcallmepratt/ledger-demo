import { API_BASE } from '@/lib/api/client';
import type { Transfer, TransferCreate } from '@/lib/api/models';
import { ApiProblem } from '@/lib/api/problem';

/** One item of the `POST /transfers/batch` response (API.md). */
export interface BatchItemResult {
  index: number;
  id: string;
  /** `created`, `exists` or a rejection code such as `exceeds_credits` / `linked_event_failed`. */
  code: string;
  transfer: Transfer | null;
  detail: string | null;
}

export function isBatchSuccess(code: string): boolean {
  return code === 'created' || code === 'exists';
}

/**
 * `POST /transfers/batch` with 1–100 transfers. Always 200 with a result per item; a failed
 * request (network, 4xx for a malformed item, 5xx) throws an ApiProblem.
 *
 * Lives here because lib/api/client.ts has no batch method yet (see the port report).
 */
export async function createTransferBatch(transfers: TransferCreate[]): Promise<BatchItemResult[]> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/transfers/batch`, {
      method: 'POST',
      headers: {
        Accept: 'application/json, application/problem+json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ transfers }),
    });
  } catch {
    throw ApiProblem.network();
  }
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text === '' ? null : JSON.parse(text);
  } catch {
    body = null;
  }
  if (!res.ok) throw ApiProblem.fromResponse(res.status, body);
  const results = (body as { results?: unknown } | null)?.results;
  if (!Array.isArray(results)) {
    throw new ApiProblem({ status: res.status, code: 'unknown_error', detail: null });
  }
  return results as BatchItemResult[];
}
