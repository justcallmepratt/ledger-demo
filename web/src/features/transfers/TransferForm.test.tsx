import { screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import type { Account, Ledger, Transfer } from '@/lib/api/models';
import { newUuid } from '@/lib/ids';
import { useNotices } from '@/lib/notices';
import { useReceipt } from '@/lib/receipt';
import { expectNoA11yViolations } from '@/test/axe';
import {
  account,
  mockFetch,
  problemBody,
  sequentialUuids,
  transfer,
  type MockReply,
  type RecordedCall,
} from '@/test/fixtures';
import { renderApp, resetNav } from '@/test/render';
import { TransferForm } from './TransferForm';

vi.mock('@/lib/ids', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/ids')>();
  return { ...actual, newUuid: vi.fn() };
});

const A1 = '11111111-1111-4111-8111-111111111111';
const A2 = '22222222-2222-4222-8222-222222222222';
const A3 = '33333333-3333-4333-8333-333333333333';
const A4 = '44444444-4444-4444-8444-444444444444';
const P1 = '55555555-5555-4555-8555-555555555555';
const ID1 = '00000000-0000-4000-8000-000000000001';
const ID2 = '00000000-0000-4000-8000-000000000002';
const LEDGERS: Ledger[] = [
  { id: 840, currency: 'USD', assetScale: 2 },
  { id: 978, currency: 'EUR', assetScale: 2 },
  { id: 392, currency: 'JPY', assetScale: 0 },
];
const ACCOUNTS: Account[] = [
  account({ id: A1, name: 'Alice wallet' }),
  account({ id: A2, name: 'Bob wallet' }),
  account({ id: A3, name: 'Euro pot', ledger: 978 }),
  account({ id: A4, name: 'Yen pot', ledger: 392 }),
];

type Reply = MockReply | ((call: RecordedCall) => MockReply | Promise<MockReply>);

/** Shows what the providers hold: notices and the receipt on screen. */
function Probe() {
  const { notices } = useNotices();
  const { current } = useReceipt();
  return (
    <div data-testid="probe" data-receipt={current?.id ?? ''}>
      {notices.map((n) => (
        <p key={n.id}>
          {n.message} [{n.code}]
        </p>
      ))}
    </div>
  );
}

let user: UserEvent;
let http: ReturnType<typeof mockFetch>;

function setup(
  opts: { accounts?: Account[] | Reply; post?: Reply; batch?: Reply; lookup?: Reply } = {},
) {
  const accounts = opts.accounts ?? ACCOUNTS;
  http = mockFetch({
    'GET /api/v1/ledgers': { body: LEDGERS },
    'GET /api/v1/accounts': Array.isArray(accounts)
      ? { body: { items: accounts, nextCursor: null } }
      : accounts,
    ...(opts.post ? { 'POST /api/v1/transfers': opts.post } : {}),
    ...(opts.batch ? { 'POST /api/v1/transfers/batch': opts.batch } : {}),
    ...(opts.lookup ? { [`GET /api/v1/transfers/${P1}`]: opts.lookup } : {}),
  });
}

async function open(opts: Parameters<typeof setup>[0] = {}) {
  setup(opts);
  const view = renderApp(
    <>
      <TransferForm />
      <Probe />
    </>,
  );
  await screen.findByRole('form', { name: 'Order ticket' });
  // Ledgers load alongside the accounts; the amount hint names the currency once known.
  await waitFor(() => expect(http.calls.some((c) => c.path === '/api/v1/ledgers')).toBe(true));
  return view;
}

const el = (id: string) => document.getElementById(id);
const field = <T extends HTMLElement = HTMLInputElement>(id: string) => {
  const e = el(id);
  if (!e) throw new Error(`#${id} not found`);
  return e as T;
};
const posts = () => http.calls.filter((c) => c.method === 'POST');
const lastBody = <T = Record<string, unknown>,>() => posts().at(-1)?.body as T;
const result = () => field<HTMLDivElement>('transfer-result');
const submitKey = (name: RegExp | string) => screen.getByRole('button', { name });

async function type(id: string, text: string) {
  await user.clear(field(id));
  if (text !== '') await user.type(field(id), text);
}

async function fill(over: { debit?: string; credit?: string; amount?: string } = {}) {
  await user.selectOptions(field('tf-debit'), over.debit ?? A1);
  await user.selectOptions(field('tf-credit'), over.credit ?? A2);
  await waitFor(() => expect(el('tf-amount-hint')).toHaveTextContent('USD'));
  await type('tf-amount', over.amount ?? '10.50');
}

function created(t: Partial<Transfer> = {}): (call: RecordedCall) => MockReply {
  return (call) => ({
    status: 201,
    body: transfer({ id: (call.body as { id: string }).id, ...t }),
  });
}

beforeEach(() => {
  resetNav('/transfers/new');
  vi.mocked(newUuid).mockImplementation(sequentialUuids());
  user = userEvent.setup();
});

describe('TransferForm', () => {
  describe('accessibility', () => {
    it('has no detectable violations on the ticket', async () => {
      const { container } = await open();
      await expectNoA11yViolations(container);
    });

    it('has no violations while showing errors and a rejection', async () => {
      const { container } = await open({
        post: { status: 422, body: problemBody('exceeds_credits', 422) },
      });
      await user.click(submitKey('Send transfer'));
      await expectNoA11yViolations(container);
      await fill();
      await user.click(submitKey('Send transfer'));
      await screen.findByText('Transfer not recorded');
      await expectNoA11yViolations(container);
    });

    it('has no violations in the Post / Void, Basket and loading states', async () => {
      setup({
        lookup: {
          body: transfer({
            id: P1,
            flags: { ...transfer().flags, pending: true },
            pendingStatus: 'PENDING',
          }),
        },
      });
      const { container } = renderApp(<TransferForm />);
      expect(screen.getByRole('status')).toHaveTextContent('Loading accounts');
      await expectNoA11yViolations(container);
      await screen.findByRole('form', { name: 'Order ticket' });
      await user.click(screen.getByLabelText('Post / Void'));
      await user.type(field('tf-pending'), P1);
      await screen.findByText('$10.50');
      await expectNoA11yViolations(container);
      await user.click(screen.getByLabelText('Basket'));
      await expectNoA11yViolations(container);
    });
  });

  it('shows the empty state when fewer than two accounts exist', async () => {
    setup({ accounts: [ACCOUNTS[0] as Account] });
    renderApp(<TransferForm />);
    expect(await screen.findByText(/needs at least two accounts/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Create accounts on the dashboard' })).toHaveAttribute(
      'href',
      '/',
    );
    expect(screen.queryByRole('form')).toBeNull();
  });

  it('hides closed accounts from the pickers', async () => {
    await open({
      accounts: [
        ...ACCOUNTS,
        account({ id: P1, name: 'Old', flags: { ...account().flags, closed: true } }),
      ],
    });
    const values = Array.from(field<HTMLSelectElement>('tf-debit').options).map((o) => o.value);
    expect(values).not.toContain(P1);
  });

  it('shows an error with a retry when accounts cannot be loaded', async () => {
    let fail = true;
    setup({
      accounts: () => {
        if (fail) throw new TypeError('Failed to fetch');
        return { body: { items: ACCOUNTS, nextCursor: null } };
      },
    });
    const { container } = renderApp(<TransferForm />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('could not be reached');
    expect(within(alert).getByText('network_error').tagName).toBe('CODE');
    await expectNoA11yViolations(container);
    fail = false;
    await user.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('form', { name: 'Order ticket' })).toBeInTheDocument();
  });

  describe('validation', () => {
    it('blocks an empty submit, ties errors to fields, focuses the first, sends nothing', async () => {
      await open();
      await user.click(submitKey('Send transfer'));
      expect(posts()).toHaveLength(0);
      const debit = field('tf-debit');
      expect(debit).toHaveAttribute('aria-invalid', 'true');
      expect(debit.getAttribute('aria-describedby')).toContain('tf-debit-error');
      await waitFor(() => expect(debit).toHaveFocus());
      expect(el('tf-debit-error')).toHaveTextContent('Debit account is required');
      expect(el('tf-credit-error')).toHaveTextContent('Credit account is required');
      expect(el('tf-amount-error')).toHaveTextContent('Amount is required');
      // Every referenced description id exists in the document.
      for (const input of document.querySelectorAll('[aria-describedby]')) {
        for (const id of (input.getAttribute('aria-describedby') ?? '').split(' ')) {
          expect(el(id), id).toBeTruthy();
        }
      }
    });

    it('focuses the first invalid field even when it is not the first field', async () => {
      await open();
      await fill({ amount: '1.234' });
      await user.click(submitKey('Send transfer'));
      await waitFor(() => expect(field('tf-amount')).toHaveFocus());
    });

    it('asks for the debit account before judging an amount', async () => {
      await open();
      await type('tf-amount', '5');
      expect(el('tf-amount-error')).toHaveTextContent('Choose a debit account first');
    });

    it('does not show errors before the user has touched a field or submitted', async () => {
      const { container } = await open();
      expect(container.querySelector('.field__error')).toBeNull();
    });

    it.each([
      ['', 'Amount is required'],
      ['abc', 'digits'],
      ['-5', 'digits'],
      ['1,000', 'digits'],
      ['10.505', '2 decimal places'],
      ['0', 'greater than zero'],
      ['0.00', 'greater than zero'],
      ['92233720368547758.08', 'larger than the ledger can hold'],
    ])('rejects amount %j with a clear message', async (amount, message) => {
      await open();
      await fill({ amount });
      await user.tab();
      expect(el('tf-amount-error')).toHaveTextContent(message);
      expect(field('tf-amount')).toHaveAttribute('aria-invalid', 'true');
    });

    it('applies the scale of the debit ledger (JPY has no decimals)', async () => {
      await open({
        accounts: [
          account({ id: A4, name: 'Yen pot', ledger: 392 }),
          account({ id: A3, name: 'Yen 2', ledger: 392 }),
        ],
      });
      await user.selectOptions(field('tf-debit'), A4);
      expect(el('tf-amount-hint')).toHaveTextContent('Whole JPY units, no decimals.');
      await type('tf-amount', '10.5');
      expect(el('tf-amount-error')).toHaveTextContent('no decimal places');
      await type('tf-amount', '1050');
      expect(el('tf-amount-error')).toBeNull();
    });

    it('validates code and reference limits', async () => {
      await open();
      await fill();
      await type('tf-code', '0');
      await type('tf-reference', 'x'.repeat(65));
      await user.click(submitKey('Send transfer'));
      expect(posts()).toHaveLength(0);
      expect(el('tf-code-error')).toHaveTextContent('at least 1');
      expect(el('tf-reference-error')).toHaveTextContent('at most 64');
      await type('tf-code', '65536');
      expect(el('tf-code-error')).toHaveTextContent('at most 65535');
      await type('tf-code', '1.5');
      expect(el('tf-code-error')).toHaveTextContent('whole number');
      await type('tf-code', '');
      expect(el('tf-code-error')).toHaveTextContent('Code is required');
    });

    it('validates the timeout only for two-phase transfers', async () => {
      await open();
      expect(el('tf-timeout')).toBeNull();
      await user.click(screen.getByLabelText('Pending'));
      await fill();
      await type('tf-timeout', '-1');
      await user.click(submitKey('Reserve funds'));
      expect(posts()).toHaveLength(0);
      expect(el('tf-timeout-error')).toHaveTextContent('at least 0');
      await type('tf-timeout', '31536001');
      expect(el('tf-timeout-error')).toHaveTextContent('at most 31536000');
      await type('tf-timeout', '1.5');
      expect(el('tf-timeout-error')).toHaveTextContent('whole number of seconds');
    });

    it('never offers the debit account on the credit side', async () => {
      resetNav('/transfers/new', `from=${A1}&to=${A1}`);
      await open();
      const credit = field<HTMLSelectElement>('tf-credit');
      expect(Array.from(credit.options).map((o) => o.value)).not.toContain(A1);
      expect(credit.value).toBe('');
    });
  });

  describe('same-ledger filtering', () => {
    it('lists only accounts of the debit account’s ledger, minus the debit account', async () => {
      await open();
      const options = () =>
        Array.from(field<HTMLSelectElement>('tf-credit').options).map((o) => o.value);
      expect(options()).toEqual(['', A1, A2, A3, A4]);
      await user.selectOptions(field('tf-debit'), A1);
      expect(options()).toEqual(['', A2]);
      expect(el('tf-credit-hint')).toHaveTextContent('Only accounts in ledger 840');
      await user.selectOptions(field('tf-debit'), A3);
      expect(options()).toEqual(['']);
    });

    it('clears a credit account that no longer matches after the debit account changes', async () => {
      await open();
      await fill();
      expect(field<HTMLSelectElement>('tf-credit').value).toBe(A2);
      await user.selectOptions(field('tf-debit'), A3);
      expect(field<HTMLSelectElement>('tf-credit').value).toBe('');
    });
  });

  describe('query-string prefill', () => {
    it('prefills the debit and credit accounts from ?from= and ?to=', async () => {
      resetNav('/transfers/new', `from=${A1}&to=${A2}`);
      await open();
      expect(field<HTMLSelectElement>('tf-debit').value).toBe(A1);
      expect(field<HTMLSelectElement>('tf-credit').value).toBe(A2);
    });

    it('ignores unknown accounts and a credit account in another ledger', async () => {
      resetNav('/transfers/new', `from=${A1}&to=${A3}`);
      await open();
      expect(field<HTMLSelectElement>('tf-debit').value).toBe(A1);
      expect(field<HTMLSelectElement>('tf-credit').value).toBe('');
    });

    it('ignores an unknown debit account', async () => {
      resetNav('/transfers/new', `from=${P1}`);
      await open();
      expect(field<HTMLSelectElement>('tf-debit').value).toBe('');
    });

    it('opens Post / Void with the pending id from ?pending=', async () => {
      resetNav('/transfers/new', `pending=${P1}`);
      await open({
        lookup: {
          body: transfer({
            id: P1,
            flags: { ...transfer().flags, pending: true },
            pendingStatus: 'PENDING',
          }),
        },
      });
      expect(screen.getByLabelText('Post / Void')).toBeChecked();
      expect(field<HTMLInputElement>('tf-pending').value).toBe(P1);
    });

    it('opens the mode named by ?mode=', async () => {
      resetNav('/transfers/new', 'mode=basket');
      await open();
      expect(screen.getByLabelText('Basket')).toBeChecked();
      expect(screen.getByRole('button', { name: 'Submit basket' })).toBeInTheDocument();
    });
  });

  describe('sending', () => {
    it('sends the exact decimal-string amount, ledger and idempotency id', async () => {
      await open({ post: created({ amount: '1050' }) });
      await fill({ amount: '10.5' });
      await type('tf-reference', '  INV-42  ');
      await user.click(submitKey('Send transfer'));
      await screen.findByText('Transfer recorded');
      expect(lastBody()).toEqual({
        id: ID1,
        debitAccountId: A1,
        creditAccountId: A2,
        amount: '1050',
        ledger: 840,
        code: 1,
        flags: { pending: false },
        timeoutSeconds: 0,
        reference: 'INV-42',
      });
      expect(result()).toHaveTextContent('$10.50');
      expect(within(result()).getByText('created').tagName).toBe('CODE');
      expect(
        within(result()).getByRole('link', { name: /Debit account 11111111/ }),
      ).toHaveAttribute('href', `/accounts/${A1}`);
    });

    it('prints the receipt and posts a success notice for a posted transfer', async () => {
      await open({ post: created() });
      await fill();
      await user.click(submitKey('Send transfer'));
      await screen.findByText('Transfer recorded');
      expect(screen.getByTestId('probe')).toHaveAttribute('data-receipt', ID1);
      expect(screen.getByTestId('probe')).toHaveTextContent('Transfer recorded. [created]');
    });

    it('sends a very large amount without floating point loss', async () => {
      await open({ post: created() });
      await fill({ amount: '92233720368547758.07' });
      await user.click(submitKey('Send transfer'));
      await screen.findByText('Transfer recorded');
      expect(lastBody<{ amount: string }>().amount).toBe('9223372036854775807');
    });

    it('sends pending flags and the timeout for a two-phase transfer, without a receipt', async () => {
      await open({
        post: created({ flags: { ...transfer().flags, pending: true }, pendingStatus: 'PENDING' }),
      });
      await user.click(screen.getByLabelText('Pending'));
      await fill();
      await type('tf-timeout', '90');
      await user.click(submitKey('Reserve funds'));
      await screen.findByText('Funds reserved');
      expect(lastBody()).toMatchObject({ flags: { pending: true }, timeoutSeconds: 90 });
      expect(result()).toHaveTextContent('PENDING');
      expect(within(result()).getByRole('link', { name: 'Pending transfers' })).toHaveAttribute(
        'href',
        '/transfers/pending',
      );
      expect(screen.getByTestId('probe')).toHaveAttribute('data-receipt', '');
      expect(screen.getByTestId('probe')).toHaveTextContent('Funds reserved.');
    });

    it('omits the reference when blank', async () => {
      await open({ post: created() });
      await fill();
      await user.click(submitKey('Send transfer'));
      await screen.findByText('Transfer recorded');
      expect(lastBody<{ reference: unknown }>().reference).toBeNull();
    });

    it('does not send twice while a request is in flight', async () => {
      let release: (r: MockReply) => void = () => {};
      await open({ post: () => new Promise<MockReply>((r) => (release = r)) });
      await fill();
      await user.click(submitKey('Send transfer'));
      const key = submitKey('Sending…');
      expect(key).toBeDisabled();
      expect(key).toHaveAttribute('aria-busy', 'true');
      await user.click(key);
      expect(posts()).toHaveLength(1);
      release({ status: 201, body: transfer() });
      await screen.findByText('Transfer recorded');
    });

    it('shows an idempotent replay (200) as already recorded, without a receipt', async () => {
      await open({ post: { status: 200, body: transfer() } });
      await fill();
      await user.click(submitKey('Send transfer'));
      await screen.findByText('Already recorded');
      expect(within(result()).getByText('exists').tagName).toBe('CODE');
      expect(result()).toHaveTextContent('already recorded. Nothing changed');
      expect(screen.getByTestId('probe')).toHaveAttribute('data-receipt', '');
      expect(screen.getByTestId('probe')).toHaveTextContent('[exists]');
    });
  });

  describe('idempotency key', () => {
    it('shows the transfer id and keeps it while the form is edited', async () => {
      await open();
      expect(screen.getByText(ID1)).toBeInTheDocument();
      await fill();
      await type('tf-amount', '3');
      expect(screen.getByText(ID1)).toBeInTheDocument();
    });

    it('reuses the same id when retrying after a network error', async () => {
      let n = 0;
      await open({
        post: (call) => {
          n++;
          if (n < 3) throw new TypeError('Failed to fetch');
          return { status: 201, body: transfer({ id: (call.body as { id: string }).id }) };
        },
      });
      await fill();
      await user.click(submitKey('Send transfer'));
      await within(result()).findByText('network_error');
      expect(result()).toHaveTextContent('Press “Retry transfer”');
      await user.click(submitKey('Retry transfer'));
      await waitFor(() => expect(posts()).toHaveLength(2));
      await user.click(await screen.findByRole('button', { name: 'Retry transfer' }));
      await screen.findByText('Transfer recorded');
      expect(posts().map((c) => (c.body as { id: string }).id)).toEqual([ID1, ID1, ID1]);
    });

    it('reuses the id after a 5xx as well', async () => {
      await open({ post: { status: 503, body: 'oops' } });
      await fill();
      await user.click(submitKey('Send transfer'));
      await within(result()).findByText('server_error');
      await user.click(submitKey('Retry transfer'));
      await waitFor(() => expect(posts()).toHaveLength(2));
      expect(posts().map((c) => (c.body as { id: string }).id)).toEqual([ID1, ID1]);
    });

    it('keeps the id after a rejection so a corrected resubmit is the same attempt', async () => {
      await open({ post: { status: 422, body: problemBody('exceeds_credits', 422) } });
      await fill();
      await user.click(submitKey('Send transfer'));
      await screen.findByText('Transfer not recorded');
      expect(result()).not.toHaveTextContent('Press “Retry transfer”');
      expect(submitKey('Send transfer')).toBeInTheDocument();
      await type('tf-amount', '1');
      await user.click(submitKey('Send transfer'));
      await waitFor(() => expect(posts()).toHaveLength(2));
      expect(posts().map((c) => (c.body as { id: string }).id)).toEqual([ID1, ID1]);
    });

    it('generates a new id only after a success', async () => {
      await open({ post: created() });
      await fill();
      await user.click(submitKey('Send transfer'));
      await screen.findByText('Transfer recorded');
      expect(lastBody<{ id: string }>().id).toBe(ID1);
      expect(screen.getByText(ID2)).toBeInTheDocument();
      // The ticket keeps the accounts but clears amount and reference.
      expect(field<HTMLSelectElement>('tf-debit').value).toBe(A1);
      expect(field('tf-amount').value).toBe('');
      await type('tf-amount', '2');
      await user.click(submitKey('Send transfer'));
      await waitFor(() => expect(posts()).toHaveLength(2));
      expect(lastBody<{ id: string }>().id).toBe(ID2);
    });

    it('generates a new id after a replay success as well', async () => {
      await open({ post: { status: 200, body: transfer() } });
      await fill();
      await user.click(submitKey('Send transfer'));
      await screen.findByText('Already recorded');
      expect(screen.getByText(ID2)).toBeInTheDocument();
    });

    it('"New transfer" deliberately regenerates the id and clears the ticket and result', async () => {
      await open({
        post: () => {
          throw new TypeError('Failed to fetch');
        },
      });
      await fill();
      await user.click(submitKey('Send transfer'));
      await within(result()).findByText('network_error');
      await user.click(screen.getByRole('button', { name: 'New transfer' }));
      expect(screen.getByText(ID2)).toBeInTheDocument();
      expect(field('tf-amount').value).toBe('');
      expect(field<HTMLSelectElement>('tf-debit').value).toBe('');
      expect(result().textContent?.trim()).toBe('');
      expect(submitKey('Send transfer')).toBeInTheDocument();
    });

    it('a mode change starts a new attempt with a new id', async () => {
      await open();
      expect(screen.getByText(ID1)).toBeInTheDocument();
      await user.click(screen.getByLabelText('Pending'));
      expect(screen.getByText(ID2)).toBeInTheDocument();
    });
  });

  describe('server result codes', () => {
    it.each([
      ['debit_account_not_found', 404, 'debit account does not exist'],
      ['credit_account_not_found', 404, 'credit account does not exist'],
      ['exceeds_credits', 422, 'does not have enough credits'],
      ['exceeds_debits', 422, 'exceed the debits'],
      ['debit_account_closed', 422, 'debit account is closed'],
      ['credit_account_closed', 422, 'credit account is closed'],
      ['transfer_must_have_same_ledger_as_accounts', 422, 'same ledger'],
      ['overflows_balance', 422, 'overflow'],
      ['amount_must_be_positive', 400, 'greater than zero'],
      ['accounts_must_be_different', 400, 'must be different'],
      ['timeout_reserved_for_pending', 400, 'only be set on a pending'],
      ['flags_are_mutually_exclusive', 400, 'cannot be combined'],
      ['id_must_not_be_nil', 400, 'all-zero id'],
      ['exists_with_different_fields', 409, 'different details'],
    ])('explains %s in words and shows the raw code', async (code, status, words) => {
      await open({ post: { status, body: problemBody(code, status) } });
      await fill();
      await user.click(submitKey('Send transfer'));
      await screen.findByText('Transfer not recorded');
      expect(result()).toHaveTextContent(words);
      expect(within(result()).getByText(code).tagName).toBe('CODE');
    });

    it('names the differing fields of exists_with_different_fields', async () => {
      await open({
        post: {
          status: 409,
          body: problemBody('exists_with_different_fields', 409, { detail: 'amount, code' }),
        },
      });
      await fill();
      await user.click(submitKey('Send transfer'));
      await screen.findByText('Transfer not recorded');
      expect(result()).toHaveTextContent('(amount, code)');
    });

    it('lists server-side validation errors by field', async () => {
      await open({
        post: {
          status: 400,
          body: problemBody('invalid_request', 400, {
            errors: [{ field: 'reference', message: 'too long' }],
          }),
        },
      });
      await fill();
      await user.click(submitKey('Send transfer'));
      await screen.findByText('Transfer not recorded');
      expect(within(result()).getByRole('listitem')).toHaveTextContent('reference: too long');
    });

    it('announces results through a polite live region', async () => {
      await open();
      expect(result()).toHaveAttribute('aria-live', 'polite');
      expect(result()).toHaveAttribute('aria-atomic', 'true');
    });
  });

  describe('Post / Void', () => {
    const pending = transfer({
      id: P1,
      amount: '5000',
      flags: { ...transfer().flags, pending: true },
      pendingStatus: 'PENDING',
    });

    async function openResolve(opts: Parameters<typeof setup>[0] = {}) {
      resetNav('/transfers/new', `pending=${P1}`);
      await open({ lookup: { body: pending }, ...opts });
      await screen.findByText('$50.00');
    }

    it('looks the pending transfer up and shows what it holds', async () => {
      await openResolve();
      const kv = document.querySelector('dl.kv');
      expect(kv).toHaveTextContent('Status◆Pending');
      expect(kv).toHaveTextContent('Expiresnever');
      expect(el('tf-amount-hint')).toHaveTextContent('Leave blank to post the full $50.00');
    });

    it('posts the full amount with "0", prints the receipt and clears the id', async () => {
      await openResolve({
        post: created({
          amount: '5000',
          flags: { ...transfer().flags, postPendingTransfer: true },
          pendingId: P1,
        }),
      });
      await user.click(submitKey('Post'));
      await screen.findByText('Pending transfer posted');
      expect(lastBody()).toEqual({
        id: ID1,
        pendingId: P1,
        amount: '0',
        flags: { postPendingTransfer: true },
        reference: null,
      });
      expect(screen.getByTestId('probe')).toHaveAttribute('data-receipt', ID1);
      expect(screen.getByTestId('probe')).toHaveTextContent('Pending transfer posted. [created]');
      expect(field('tf-pending').value).toBe('');
    });

    it('posts a partial amount in the pending transfer’s scale', async () => {
      await openResolve({ post: created() });
      await type('tf-amount', '12.5');
      await user.click(submitKey('Post'));
      await screen.findByText('Pending transfer posted');
      expect(lastBody<{ amount: string }>().amount).toBe('1250');
    });

    it('refuses a partial amount above the pending amount', async () => {
      await openResolve();
      await type('tf-amount', '50.01');
      await user.click(submitKey('Post'));
      expect(posts()).toHaveLength(0);
      expect(el('tf-amount-error')).toHaveTextContent('more than the pending transfer holds');
    });

    it('voids with key--stop and amount "0", without a receipt', async () => {
      await openResolve({
        post: created({ flags: { ...transfer().flags, voidPendingTransfer: true }, pendingId: P1 }),
      });
      const voidKey = submitKey('Void');
      expect(voidKey).toHaveClass('key', 'key--stop');
      expect(submitKey('Post')).toHaveClass('key', 'key--go');
      await type('tf-amount', 'not a number');
      await user.click(voidKey);
      await screen.findByText('Pending transfer voided');
      expect(lastBody()).toEqual({
        id: ID1,
        pendingId: P1,
        amount: '0',
        flags: { voidPendingTransfer: true },
        reference: null,
      });
      expect(screen.getByTestId('probe')).toHaveAttribute('data-receipt', '');
    });

    it('requires a well-formed pending id', async () => {
      await open();
      await user.click(screen.getByLabelText('Post / Void'));
      await user.click(submitKey('Post'));
      expect(el('tf-pending-error')).toHaveTextContent('Pending transfer id is required');
      await waitFor(() => expect(field('tf-pending')).toHaveFocus());
      await type('tf-pending', 'abc');
      expect(el('tf-pending-error')).toHaveTextContent('full transfer id');
      expect(posts()).toHaveLength(0);
    });

    it('reports a pending transfer that does not exist', async () => {
      resetNav('/transfers/new', `pending=${P1}`);
      await open({ lookup: { status: 404, body: problemBody('transfer_not_found', 404) } });
      await user.click(submitKey('Post'));
      await waitFor(() =>
        expect(el('tf-pending-error')).toHaveTextContent('pending transfer does not exist'),
      );
      expect(posts()).toHaveLength(0);
    });

    it.each([
      ['POSTED', 'already posted'],
      ['VOIDED', 'already voided'],
      ['EXPIRED', 'has expired'],
    ] as const)('refuses a transfer that is already %s', async (status, words) => {
      resetNav('/transfers/new', `pending=${P1}`);
      await open({ lookup: { body: { ...pending, pendingStatus: status } } });
      await screen.findByText('$50.00');
      await user.click(submitKey('Post'));
      expect(el('tf-pending-error')).toHaveTextContent(words);
      expect(posts()).toHaveLength(0);
    });

    it('refuses a transfer that is not a pending one', async () => {
      resetNav('/transfers/new', `pending=${P1}`);
      await open({ lookup: { body: transfer({ id: P1, amount: '5000' }) } });
      await screen.findByText('$50.00');
      await user.click(submitKey('Void'));
      expect(el('tf-pending-error')).toHaveTextContent('not a pending transfer');
    });

    it.each([
      ['pending_transfer_expired', 'has expired'],
      ['exceeds_pending_transfer_amount', 'more than the pending transfer holds'],
      [
        'pending_transfer_has_different_amount',
        "amount does not match the pending transfer's amount",
      ],
      ['pending_id_required', 'needs the id of the pending transfer'],
      ['ledger_must_match', 'must match the ledger of the pending transfer'],
    ])('explains the post/void rejection %s', async (code, words) => {
      await openResolve({ post: { status: 422, body: problemBody(code, 422) } });
      await user.click(submitKey('Post'));
      await screen.findByText('Transfer not recorded');
      expect(result()).toHaveTextContent(words);
      expect(within(result()).getByText(code).tagName).toBe('CODE');
    });

    it('keeps the id and offers "Retry post" after a network error', async () => {
      let n = 0;
      await openResolve({
        post: (call) => {
          if (n++ === 0) throw new TypeError('Failed to fetch');
          return created()(call);
        },
      });
      await user.click(submitKey('Post'));
      await within(result()).findByText('network_error');
      expect(result()).toHaveTextContent('Press “Retry post”');
      await user.click(submitKey('Retry post'));
      await screen.findByText('Pending transfer posted');
      expect(posts().map((c) => (c.body as { id: string }).id)).toEqual([ID1, ID1]);
    });
  });

  describe('Basket', () => {
    async function openBasket(opts: Parameters<typeof setup>[0] = {}) {
      resetNav('/transfers/new', 'mode=basket');
      return open(opts);
    }

    async function addLine(amount: string) {
      await fill({ amount });
      await user.click(screen.getByRole('button', { name: 'Add line' }));
    }

    const basketTable = () => screen.getByRole('table', { name: 'Basket lines' });

    it('builds a basket of lines and submits it as one linked chain', async () => {
      await openBasket({
        batch: (call) => ({
          body: {
            results: (call.body as { transfers: { id: string }[] }).transfers.map((t, index) => ({
              index,
              id: t.id,
              code: 'created',
              transfer: transfer({ id: t.id }),
              detail: null,
            })),
          },
        }),
      });
      await addLine('1');
      await addLine('2.5');
      expect(within(basketTable()).getAllByRole('row')).toHaveLength(3);
      expect(basketTable()).toHaveTextContent('$2.50');
      expect(field('tf-amount').value).toBe('');
      await user.click(screen.getByRole('button', { name: 'Submit basket' }));
      await screen.findByText('Basket recorded');
      const body = lastBody<{ transfers: Record<string, unknown>[] }>();
      expect(body.transfers).toEqual([
        {
          id: ID2,
          debitAccountId: A1,
          creditAccountId: A2,
          amount: '100',
          ledger: 840,
          code: 1,
          reference: null,
          flags: { linked: true },
        },
        {
          id: '00000000-0000-4000-8000-000000000003',
          debitAccountId: A1,
          creditAccountId: A2,
          amount: '250',
          ledger: 840,
          code: 1,
          reference: null,
          flags: { linked: false },
        },
      ]);
      const log = screen.getByRole('table', { name: 'Basket job log' });
      const logRows = within(log).getAllByRole('row');
      expect(logRows[1]).toHaveTextContent('LINE 01');
      expect(logRows[1]).toHaveTextContent('RC=0000');
      expect(within(log).getAllByText('Posted')).toHaveLength(2);
      expect(result()).toHaveTextContent(
        /JOB LEDGER\.BASKET\s+SUBMITTED \d\d:\d\d:\d\d UTC\s+2 LINES/,
      );
      expect(result()).toHaveTextContent('JOB ENDED — 2 OF 2 APPLIED');
      expect(result()).not.toHaveTextContent('ALL OR NOTHING');
      expect(screen.getByTestId('probe')).toHaveTextContent('Basket recorded: 2 linked transfers.');
      expect(screen.getByText(/The basket is empty/)).toBeInTheDocument();
    });

    it('shows the failing line with its code and the others as linked_event_failed', async () => {
      const { container } = await openBasket({
        batch: (call) => {
          const ts = (call.body as { transfers: { id: string }[] }).transfers;
          return {
            body: {
              results: ts.map((t, index) => ({
                index,
                id: t.id,
                code: index === 1 ? 'exceeds_credits' : 'linked_event_failed',
                transfer: null,
                detail: null,
              })),
            },
          };
        },
      });
      await addLine('1');
      await addLine('2');
      await addLine('3');
      await user.click(screen.getByRole('button', { name: 'Submit basket' }));
      await screen.findByText('Basket not recorded');
      const rows = within(screen.getByRole('table', { name: 'Basket job log' })).getAllByRole(
        'row',
      );
      expect(rows).toHaveLength(4);
      expect(rows[1]).toHaveTextContent('LINE 01');
      expect(rows[1]).toHaveTextContent('RC=0004');
      expect(rows[1]).toHaveTextContent('Rolled back');
      expect(rows[1]).toHaveTextContent('linked_event_failed');
      expect(rows[1]).toHaveTextContent('Another transfer in the same linked chain failed');
      expect(rows[2]).toHaveTextContent('RC=0008');
      expect(rows[2]).toHaveTextContent('Rejected');
      expect(rows[2]).toHaveTextContent('(failed line)');
      expect(rows[1]).not.toHaveTextContent('(failed line)');
      expect(rows[2]).toHaveTextContent('exceeds_credits');
      expect(rows[2]).toHaveTextContent('does not have enough credits');
      expect(rows[3]).toHaveTextContent('linked_event_failed');
      expect(rows[2]).toHaveTextContent('$2.00');
      expect(result()).toHaveTextContent('JOB ENDED — 0 OF 3 APPLIED (ALL OR NOTHING)');
      expect(result()).toHaveAttribute('aria-live', 'polite');
      // The basket stays so the bad line can be removed and the rest resubmitted.
      expect(within(basketTable()).getAllByRole('row')).toHaveLength(4);
      await expectNoA11yViolations(container);
      await user.click(screen.getByRole('button', { name: 'Remove line 2' }));
      expect(within(basketTable()).getAllByRole('row')).toHaveLength(3);
    });

    it('keeps every line id when retrying after a network error', async () => {
      let n = 0;
      await openBasket({
        batch: (call) => {
          if (n++ === 0) throw new TypeError('Failed to fetch');
          const ts = (call.body as { transfers: { id: string }[] }).transfers;
          return {
            body: {
              results: ts.map((t, index) => ({
                index,
                id: t.id,
                code: 'exists',
                transfer: transfer({ id: t.id }),
                detail: null,
              })),
            },
          };
        },
      });
      await addLine('1');
      await user.click(screen.getByRole('button', { name: 'Submit basket' }));
      await screen.findByText('Basket not recorded');
      expect(result()).toHaveTextContent('Press “Retry basket”');
      expect(within(result()).getByRole('table', { name: 'Basket job log' })).toHaveTextContent(
        'RC=0012',
      );
      expect(result()).toHaveTextContent('JOB ABENDED — NO REPLY, 0 OF 1 CONFIRMED');
      await user.click(screen.getByRole('button', { name: 'Retry basket' }));
      await screen.findByText('Basket recorded');
      const ids = posts().map((c) => (c.body as { transfers: { id: string }[] }).transfers[0]?.id);
      expect(ids).toEqual([ID2, ID2]);
      expect(screen.getByTestId('probe')).toHaveTextContent(
        'Basket was already recorded. Nothing changed. [exists]',
      );
    });

    it('validates a line before adding it and refuses an empty basket', async () => {
      await openBasket();
      await user.click(screen.getByRole('button', { name: 'Add line' }));
      expect(el('tf-debit-error')).toHaveTextContent('Debit account is required');
      await waitFor(() => expect(field('tf-debit')).toHaveFocus());
      await user.click(screen.getByRole('button', { name: 'Submit basket' }));
      expect(screen.getByRole('alert')).toHaveTextContent('Add at least one line');
      expect(posts()).toHaveLength(0);
    });

    it('explains a request-level rejection of the whole basket', async () => {
      await openBasket({
        batch: {
          status: 400,
          body: problemBody('invalid_request', 400, {
            errors: [{ field: 'transfers[0].amount', message: 'must be a number' }],
          }),
        },
      });
      await addLine('1');
      await user.click(screen.getByRole('button', { name: 'Submit basket' }));
      await screen.findByText('Basket not recorded');
      expect(within(result()).getByRole('listitem')).toHaveTextContent(
        'transfers[0].amount: must be a number',
      );
    });
  });
});
