import type { TransferCreate } from '@/lib/api/models';

export type PendingAction = 'post' | 'void';

/**
 * The POST /transfers body that posts or voids a pending transfer. Accounts, ledger and code
 * are inherited from the pending transfer, so they are not sent. `amount` is "0" for a void
 * and for a full post; a partial post carries the explicit minor-unit amount.
 */
export function buildResolution(
  action: PendingAction,
  id: string,
  pendingId: string,
  amountMinor: string,
): TransferCreate {
  return {
    id,
    pendingId,
    amount: amountMinor,
    flags: { postPendingTransfer: action === 'post', voidPendingTransfer: action === 'void' },
  };
}

/** A rejection that says the hold is already resolved or gone: the listed row is stale. */
export function isStaleHold(code: string): boolean {
  return /^pending_transfer_(already_|expired|not_)/.test(code);
}
