import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import type { Account, BalanceSnapshot, Ledger, Transfer } from '@/lib/api/models';
import { expectNoA11yViolations } from '@/test/axe';
import { account, mockFetch, problemBody, transfer, USD } from '@/test/fixtures';
import { renderApp, resetNav } from '@/test/render';
import {
  AccountDetail,
  counterpartyOf,
  directionFor,
  movesPostedBalance,
  runningBalances,
} from './AccountDetail';

const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

const OUT = transfer({
  id: 't-out',
  debitAccountId: ME,
  creditAccountId: OTHER,
  amount: '300',
  seq: '2',
  reference: 'INV-1',
});
const IN = transfer({
  id: 't-in',
  debitAccountId: OTHER,
  creditAccountId: ME,
  amount: '1000',
  seq: '1',
});

const FLAGS_NONE = {
  debitsMustNotExceedCredits: false,
  creditsMustNotExceedDebits: false,
  history: false,
  closed: false,
};

const DEFAULT = account({
  id: ME,
  debitsPosted: '300',
  creditsPosted: '1000',
  debitsPending: '100',
  creditsPending: '0',
  flags: { ...FLAGS_NONE, debitsMustNotExceedCredits: true },
});
const WITH_HISTORY = account({ id: ME, flags: { ...FLAGS_NONE, history: true } });

function snap(n: number): BalanceSnapshot {
  return {
    transferId: `t${n}`,
    seq: String(n),
    timestamp: '2026-11-26T08:05:00Z',
    debitsPending: '0',
    debitsPosted: '300',
    creditsPending: '0',
    creditsPosted: '1000',
  };
}

const JPY: Ledger = { id: 392, currency: 'JPY', assetScale: 0 };

const PENDING_FLAGS = {
  linked: false,
  pending: true,
  postPendingTransfer: false,
  voidPendingTransfer: false,
};

function setup(
  acc: Account | 'not-found' = DEFAULT,
  opts: {
    transfers?: Transfer[];
    transfersCursor?: string | null;
    history?: BalanceSnapshot[];
    ledgers?: Ledger[];
  } = {},
) {
  return mockFetch({
    'GET /api/v1/ledgers': { body: opts.ledgers ?? [USD] },
    [`GET /api/v1/accounts/${ME}`]:
      acc === 'not-found'
        ? { status: 404, body: problemBody('account_not_found', 404) }
        : { body: acc },
    [`GET /api/v1/accounts/${ME}/transfers`]: {
      body: { items: opts.transfers ?? [OUT, IN], nextCursor: opts.transfersCursor ?? null },
    },
    [`GET /api/v1/accounts/${ME}/balances`]: {
      body: { items: opts.history ?? [snap(2), snap(1)], nextCursor: null },
    },
  });
}

/** Waits for the account, its transfers and the ledgers (so amounts are formatted). */
async function open(symbol = '$'): Promise<HTMLElement> {
  const { container } = renderApp(<AccountDetail id={ME} />);
  await screen.findByRole('heading', { level: 1, name: 'Alice wallet' });
  await waitFor(() => expect(screen.queryByText(/Loading transfers/)).not.toBeInTheDocument());
  await waitFor(() => expect(container.textContent).toContain(symbol));
  return container;
}

function transferTable(): HTMLElement {
  return screen.getByRole('table', { name: /^Transfers table/ });
}

function transferRows(): HTMLElement[] {
  return within(transferTable()).getAllByRole('row').slice(1);
}

/** Text of each cell of a register row: Date, Ref, Counterparty, Debit, Clr, Credit, Balance. */
function cells(row: HTMLElement): string[] {
  return Array.from(row.querySelectorAll('th, td')).map((c) => c.textContent ?? '');
}

function kv(container: HTMLElement): string[] {
  const dts = Array.from(container.querySelectorAll('dl.kv dt'));
  return dts.map((dt) => `${dt.textContent} ${dt.nextElementSibling?.textContent ?? ''}`);
}

beforeEach(() => resetNav(`/accounts/${ME}`));

describe('AccountDetail', () => {
  it('has no accessibility violations when loaded, with history', async () => {
    setup(WITH_HISTORY);
    const el = await open();
    await screen.findByRole('table', { name: /Balance after each transfer/ });
    await expectNoA11yViolations(el);
  });

  it('has no accessibility violations in the error state', async () => {
    setup('not-found');
    const { container } = renderApp(<AccountDetail id={ME} />);
    await screen.findByRole('alert');
    await expectNoA11yViolations(container);
  });

  it('has no accessibility violations while loading and when empty', async () => {
    setup(DEFAULT, { transfers: [] });
    const { container } = renderApp(<AccountDetail id={ME} />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading account');
    await expectNoA11yViolations(container);
    await screen.findByText('No transfers touch this account yet.');
    await expectNoA11yViolations(container);
  });

  it('shows the four counters, both nets, flags and the account facts', async () => {
    setup();
    const el = await open();
    expect(kv(el)).toEqual([
      'Name Alice wallet',
      `Id ${ME}`,
      'Ledger 840 · USD',
      'Code 1',
      'Flags [D≤C]Debits must not exceed credits',
      'Created 26 Nov 2026, 08:00:00 UTC',
      'Debits posted $3.00',
      'Debits pending $1.00',
      'Credits posted $10.00',
      'Credits pending $0.00',
      'Net (posted) $7.00',
      'Net (pending) -$1.00',
    ]);
    expect(el.textContent).toContain('Net = credits − debits');
    expect(screen.getByTitle('Debits must not exceed credits')).toBeInTheDocument();
  });

  it('says when an account has no flags', async () => {
    setup(account({ id: ME }));
    await open();
    expect(screen.getByText(/No flags/)).toBeInTheDocument();
  });

  it('links back to the dashboard and to a new transfer', async () => {
    setup();
    await open();
    expect(screen.getByRole('link', { name: '◂ ACCOUNTS' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: 'NEW TRANSFER ▸' })).toHaveAttribute(
      'href',
      '/transfers/new',
    );
  });

  it('shows the register in served order, amounts in the Debit or Credit column', async () => {
    setup();
    await open();
    const [out, inbound] = transferRows();
    const o = cells(out!);
    expect(o[1]).toBe('t-out');
    expect(o[2]).toBe('22222222INV-1');
    expect(o[3]).toBe('$3.00');
    expect(o[4]).toBe('●Posted');
    expect(o[5]).toBe('');
    expect(o[6]).toBe('$7.00');
    expect(within(out!).getByRole('rowheader')).toHaveTextContent('t-out');
    expect(within(out!).getByRole('link')).toHaveAttribute('href', `/accounts/${OTHER}`);
    expect(within(out!).getByRole('link')).toHaveTextContent('22222222');
    const n = cells(inbound!);
    expect(n[3]).toBe('');
    expect(n[5]).toBe('$10.00');
    expect(n[6]).toBe('$10.00');
    expect(within(inbound!).getByRole('link')).toHaveAttribute('href', `/accounts/${OTHER}`);
  });

  it('names the counterparty when its account can be loaded', async () => {
    const http = setup();
    http.set(`GET /api/v1/accounts/${OTHER}`, {
      body: account({ id: OTHER, name: 'Bob wallet' }),
    });
    await open();
    const [out] = transferRows();
    await waitFor(() => expect(within(out!).getByRole('link')).toHaveTextContent('Bob wallet'));
    expect(within(out!).getByRole('link')).toHaveAttribute('title', OTHER);
    // One lookup per distinct counterparty.
    expect(http.calls.filter((c) => c.path === `/api/v1/accounts/${OTHER}`)).toHaveLength(1);
  });

  it('walks the running balance back from the current posted balance, skipping holds', async () => {
    // Current posted: credits 1000 - debits 450 = 550. Newest first.
    setup(account({ id: ME, creditsPosted: '1000', debitsPosted: '450', debitsPending: '70' }), {
      transfers: [
        transfer({
          id: 'post-1',
          debitAccountId: ME,
          creditAccountId: OTHER,
          amount: '50',
          flags: { ...PENDING_FLAGS, pending: false, postPendingTransfer: true },
        }),
        transfer({
          id: 'hold-1',
          debitAccountId: ME,
          creditAccountId: OTHER,
          amount: '70',
          flags: PENDING_FLAGS,
          pendingStatus: 'PENDING',
        }),
        transfer({
          id: 'hold-0',
          debitAccountId: ME,
          creditAccountId: OTHER,
          amount: '50',
          flags: PENDING_FLAGS,
          pendingStatus: 'POSTED',
        }),
        transfer({ id: 'out-1', debitAccountId: ME, creditAccountId: OTHER, amount: '400' }),
        transfer({ id: 'in-1', debitAccountId: OTHER, creditAccountId: ME, amount: '1000' }),
      ],
    });
    await open();
    const rows = transferRows().map(cells);
    expect(rows.map((r) => r[6])).toEqual([
      '$5.50',
      '—Not posted',
      '—Not posted',
      '$6.00',
      '$10.00',
    ]);
    // A hold keeps its amount on its side, but does not move the balance.
    expect(rows[1]![3]).toBe('$0.70');
    expect(rows[1]![4]).toBe('◆Pending');
  });

  it('labels the balance column as derived while older pages are not loaded', async () => {
    setup(DEFAULT, { transfersCursor: 'next-page' });
    await open();
    const table = transferTable();
    expect(within(table).getByRole('columnheader', { name: 'Derived balance' })).toBeVisible();
    expect(table.querySelector('caption')).toHaveTextContent(
      /worked back from the account's current posted balance; older transfers are not loaded/,
    );
  });

  it('formats a zero-decimal currency (JPY) in every amount column', async () => {
    setup(account({ id: ME, ledger: 392, creditsPosted: '120000', debitsPosted: '4500' }), {
      ledgers: [USD, JPY],
      transfers: [
        transfer({
          id: 'y-out',
          ledger: 392,
          debitAccountId: ME,
          creditAccountId: OTHER,
          amount: '4500',
        }),
        transfer({
          id: 'y-in',
          ledger: 392,
          debitAccountId: OTHER,
          creditAccountId: ME,
          amount: '120000',
        }),
      ],
    });
    await open('¥');
    const [out, inbound] = transferRows().map(cells);
    expect(out![3]).toBe('¥4,500');
    expect(out![6]).toBe('¥115,500');
    expect(inbound![5]).toBe('¥120,000');
    expect(inbound![6]).toBe('¥120,000');
  });

  it('has no accessibility violations with holds, memos and a derived balance', async () => {
    setup(DEFAULT, {
      transfersCursor: 'next-page',
      transfers: [
        transfer({
          id: 'h',
          debitAccountId: ME,
          creditAccountId: OTHER,
          flags: PENDING_FLAGS,
          pendingStatus: 'PENDING',
          reference: 'HOLD-9',
        }),
        OUT,
        IN,
      ],
    });
    const el = await open();
    await expectNoA11yViolations(el);
  });

  it('has a captioned transfers table with column and row headers', async () => {
    setup();
    await open();
    const table = transferTable();
    expect(table.querySelector('caption')).toHaveTextContent(/Debit = money out/);
    expect(table).toHaveAccessibleDescription(/Newest first/);
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['Date (UTC)', 'Ref', 'Counterparty', 'Debit', 'Clr', 'Credit', 'Balance']);
    expect(within(table).getAllByRole('rowheader')).toHaveLength(2);
  });

  it('shows the status of a two-phase transfer as glyph and word', async () => {
    setup(DEFAULT, {
      transfers: [
        transfer({
          id: 'p',
          debitAccountId: ME,
          creditAccountId: OTHER,
          flags: PENDING_FLAGS,
          pendingStatus: 'PENDING',
        }),
      ],
    });
    await open();
    const [row] = transferRows();
    const tag = row!.querySelector('.tag');
    expect(tag).toHaveTextContent('◆Pending');
    expect(tag).toHaveClass('tag--neutral');
  });

  it('pages transfers with the cursor via MORE', async () => {
    const http = setup(DEFAULT, { transfersCursor: 'next-page' });
    await open();
    http.set(`GET /api/v1/accounts/${ME}/transfers`, (call) => {
      expect(call.query.get('cursor')).toBe('next-page');
      return {
        body: {
          items: [
            transfer({
              id: 'older',
              debitAccountId: OTHER,
              creditAccountId: ME,
              amount: '5',
              seq: '0',
            }),
          ],
          nextCursor: null,
        },
      };
    });
    fireEvent.click(screen.getByRole('button', { name: 'More transfers' }));
    await waitFor(() => expect(transferRows()).toHaveLength(3));
    expect(screen.queryByRole('button', { name: /More transfers/ })).not.toBeInTheDocument();
    const pages = http.calls.filter((c) => c.path === `/api/v1/accounts/${ME}/transfers`);
    expect(pages.map((c) => c.query.get('cursor'))).toEqual([null, 'next-page']);
    expect(pages[0]?.query.get('limit')).toBe('25');
  });

  it('shows a failed MORE page without losing the rows', async () => {
    const http = setup(DEFAULT, { transfersCursor: 'next-page' });
    await open();
    http.set(`GET /api/v1/accounts/${ME}/transfers`, { status: 500, body: {} });
    fireEvent.click(screen.getByRole('button', { name: 'More transfers' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('server_error');
    expect(transferRows()).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'More transfers' })).toBeEnabled();
  });

  it('shows an empty state without transfers', async () => {
    setup(DEFAULT, { transfers: [] });
    renderApp(<AccountDetail id={ME} />);
    expect(await screen.findByText('No transfers touch this account yet.')).toBeInTheDocument();
  });

  describe('balance history', () => {
    it('shows the history pane only for accounts with the history flag', async () => {
      setup(WITH_HISTORY);
      await open();
      expect(screen.getByRole('heading', { name: 'BALANCE HISTORY' })).toBeInTheDocument();
      const table = await screen.findByRole('table', { name: /Balance after each transfer/ });
      const rows = within(table).getAllByRole('row').slice(1);
      expect(rows).toHaveLength(2);
      expect(rows[0]).toHaveTextContent('$7.00');
    });

    it('does not request history without the flag', async () => {
      const http = setup();
      await open();
      expect(screen.queryByRole('heading', { name: 'BALANCE HISTORY' })).not.toBeInTheDocument();
      expect(http.calls.some((c) => c.path.endsWith('/balances'))).toBe(false);
    });

    it('shows an empty history', async () => {
      setup(WITH_HISTORY, { history: [] });
      await open();
      expect(await screen.findByText('No balance snapshots yet.')).toBeInTheDocument();
    });

    it('explains history_not_enabled without offering a retry', async () => {
      const http = setup(WITH_HISTORY);
      http.set(`GET /api/v1/accounts/${ME}/balances`, {
        status: 422,
        body: problemBody('history_not_enabled', 422),
      });
      renderApp(<AccountDetail id={ME} />);
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('Balance history is not enabled for this account.');
      expect(within(alert).getByText('history_not_enabled').tagName).toBe('CODE');
      expect(within(alert).queryByRole('button')).not.toBeInTheDocument();
    });

    it('retries a failed history load', async () => {
      const http = setup(WITH_HISTORY);
      http.set(`GET /api/v1/accounts/${ME}/balances`, { status: 503, body: {} });
      renderApp(<AccountDetail id={ME} />);
      expect(await screen.findByText('Balance history could not be loaded.')).toBeInTheDocument();
      http.set(`GET /api/v1/accounts/${ME}/balances`, {
        body: { items: [snap(1)], nextCursor: null },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(
        await screen.findByRole('table', { name: /Balance after each transfer/ }),
      ).toBeInTheDocument();
    });
  });

  describe('failure and loading states', () => {
    it('shows a loading state first', () => {
      setup();
      renderApp(<AccountDetail id={ME} />);
      expect(screen.getByRole('status')).toHaveTextContent('Loading account');
    });

    it('explains account_not_found in words with the raw code, and links back', async () => {
      setup('not-found');
      renderApp(<AccountDetail id={ME} />);
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('That account does not exist.');
      expect(within(alert).getByText('account_not_found').tagName).toBe('CODE');
      expect(within(alert).queryByRole('button')).not.toBeInTheDocument();
      expect(screen.getByRole('link', { name: '◂ Back to the dashboard' })).toHaveAttribute(
        'href',
        '/',
      );
    });

    it('retries an account load that failed on the server', async () => {
      const http = setup();
      http.set(`GET /api/v1/accounts/${ME}`, { status: 500, body: {} });
      renderApp(<AccountDetail id={ME} />);
      await screen.findByText('This account could not be loaded.');
      http.set(`GET /api/v1/accounts/${ME}`, { body: DEFAULT });
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(
        await screen.findByRole('heading', { level: 1, name: 'Alice wallet' }),
      ).toBeInTheDocument();
    });

    it('shows a transfers error with retry', async () => {
      const http = setup();
      http.set(`GET /api/v1/accounts/${ME}/transfers`, { status: 500, body: {} });
      renderApp(<AccountDetail id={ME} />);
      expect(await screen.findByText('Transfers could not be loaded.')).toBeInTheDocument();
      http.set(`GET /api/v1/accounts/${ME}/transfers`, { body: { items: [], nextCursor: null } });
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(await screen.findByText('No transfers touch this account yet.')).toBeInTheDocument();
    });

    it('reloads when the route id changes', async () => {
      const http = setup();
      http.set(`GET /api/v1/accounts/${OTHER}`, {
        body: account({ id: OTHER, name: 'Bob wallet' }),
      });
      http.set(`GET /api/v1/accounts/${OTHER}/transfers`, {
        body: { items: [], nextCursor: null },
      });
      function Harness() {
        const [id, setId] = useState(ME);
        return (
          <>
            <button type="button" onClick={() => setId(OTHER)}>
              switch
            </button>
            <AccountDetail id={id} />
          </>
        );
      }
      renderApp(<Harness />);
      await screen.findByRole('heading', { level: 1, name: 'Alice wallet' });
      fireEvent.click(screen.getByRole('button', { name: 'switch' }));
      expect(
        await screen.findByRole('heading', { level: 1, name: 'Bob wallet' }),
      ).toBeInTheDocument();
      expect(await screen.findByText('No transfers touch this account yet.')).toBeInTheDocument();
      expect(http.calls.some((c) => c.path === `/api/v1/accounts/${OTHER}/transfers`)).toBe(true);
    });
  });
});

describe('transfer direction helpers', () => {
  it('computes direction and counterparty relative to an account', () => {
    expect(directionFor(OUT, ME)).toBe('debit');
    expect(directionFor(IN, ME)).toBe('credit');
    expect(counterpartyOf(OUT, ME)).toBe(OTHER);
    expect(counterpartyOf(IN, ME)).toBe(OTHER);
  });
});

describe('runningBalances', () => {
  it('counts plain transfers and posts, not holds or voids', () => {
    const post = transfer({
      flags: { ...PENDING_FLAGS, pending: false, postPendingTransfer: true },
    });
    const voided = transfer({
      flags: { ...PENDING_FLAGS, pending: false, voidPendingTransfer: true },
    });
    const hold = transfer({ flags: PENDING_FLAGS, pendingStatus: 'POSTED' });
    expect(movesPostedBalance(OUT)).toBe(true);
    expect(movesPostedBalance(post)).toBe(true);
    expect(movesPostedBalance(voided)).toBe(false);
    expect(movesPostedBalance(hold)).toBe(false);
  });

  it('is exact beyond Number precision and can go negative', () => {
    const big = '9223372036854775807';
    const rows = [
      transfer({ debitAccountId: OTHER, creditAccountId: ME, amount: big }),
      transfer({ debitAccountId: ME, creditAccountId: OTHER, amount: '1' }),
    ];
    expect(runningBalances(rows, ME, big)).toEqual([big, '0']);
    expect(runningBalances([OUT], ME, '-5')).toEqual(['-5']);
    expect(runningBalances([], ME, '0')).toEqual([]);
  });
});
