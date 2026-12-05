import { ApiProblem } from './problem';
import { RESULT_MESSAGES, describeProblem, messageForCode } from './result-codes';

/** Every code listed in docs/API.md's result table (the `<field>` family is covered separately). */
const API_MD_CODES = [
  'created',
  'exists',
  'exists_with_different_fields',
  'id_must_not_be_nil',
  'flags_are_mutually_exclusive',
  'amount_must_be_positive',
  'accounts_must_be_different',
  'pending_id_required',
  'pending_id_must_be_null',
  'timeout_reserved_for_pending',
  'linked_not_allowed',
  'invalid_request',
  'debit_account_not_found',
  'credit_account_not_found',
  'pending_transfer_not_found',
  'ledger_must_match',
  'transfer_must_have_same_ledger_as_accounts',
  'pending_transfer_not_pending',
  'pending_transfer_already_posted',
  'pending_transfer_already_voided',
  'pending_transfer_expired',
  'exceeds_pending_transfer_amount',
  'debit_account_closed',
  'credit_account_closed',
  'exceeds_credits',
  'exceeds_debits',
  'overflows_balance',
  'linked_event_failed',
  'linked_event_chain_open',
  'account_not_found',
  'transfer_not_found',
  'history_not_enabled',
];

describe('result code messages', () => {
  it.each(API_MD_CODES)('has a human message for %s', (code) => {
    const msg = messageForCode(code);
    expect(msg.length).toBeGreaterThan(10);
    expect(msg).not.toContain('_');
    expect(RESULT_MESSAGES[code]).toBeDefined();
  });

  it('every message is a sentence for people (no raw codes inside)', () => {
    for (const [code, msg] of Object.entries(RESULT_MESSAGES)) {
      expect(msg, code).toMatch(/[.!]$/);
      expect(msg, code).not.toMatch(/[a-z]+_[a-z]+/);
    }
  });

  it('handles the pending_transfer_has_different_<field> family', () => {
    expect(messageForCode('pending_transfer_has_different_debit_account_id')).toBe(
      "The debit account id does not match the pending transfer's debit account id.",
    );
    expect(messageForCode('pending_transfer_has_different_ledger')).toContain('ledger');
    expect(messageForCode('pending_transfer_has_different_code')).toContain('code');
  });

  it('handles exists_with_different_<field> and appends detail for the generic form', () => {
    expect(messageForCode('exists_with_different_amount')).toContain('amount');
    expect(messageForCode('exists_with_different_fields', 'amount, code')).toContain(
      '(amount, code)',
    );
    expect(messageForCode('exists_with_different_fields')).not.toContain('(');
  });

  it('falls back to the detail, then a generic sentence, for unknown codes', () => {
    expect(messageForCode('brand_new_code', 'Server says so')).toBe('Server says so');
    expect(messageForCode('brand_new_code')).toBe('Something unexpected went wrong.');
  });

  it('describeProblem returns the message and the raw code', () => {
    const p = new ApiProblem({ status: 422, code: 'exceeds_credits', title: 'x' });
    expect(describeProblem(p)).toEqual({
      message: RESULT_MESSAGES['exceeds_credits'],
      code: 'exceeds_credits',
    });
  });

  it('has client-side messages for network and server failures', () => {
    expect(messageForCode('network_error')).toMatch(/could not be reached/);
    expect(messageForCode('server_error')).toMatch(/problem/);
  });
});
