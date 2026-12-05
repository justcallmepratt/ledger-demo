import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import type { Account, BalanceSnapshot, Transfer } from '@/lib/api/models';
import { expectNoA11yViolations } from '@/test/axe';
import { account, mockFetch, problemBody, transfer, USD } from '@/test/fixtures';
import { renderApp, resetNav } from '@/test/render';
import { AccountDetail, counterpartyOf, directionFor } from './AccountDetail';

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

function setup(
  acc: Account | 'not-found' = DEFAULT,
  opts: {
    transfers?: Transfer[];
    transfersCursor?: string | null;
    history?: BalanceSnapshot[];
  } = {},
) {
  return mockFetch({
    'GET /api/v1/ledgers': { body: [USD] },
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
async function open(): Promise<HTMLElement> {
  const { container } = renderApp(<AccountDetail id={ME} />);
  await screen.findByRole('heading', { level: 1, name: 'Alice wallet' });
  await waitFor(() => expect(screen.queryByText(/Loading transfers/)).not.toBeInTheDocument());
  await waitFor(() => expect(container.textContent).toContain('$'));
  return container;
}

function transferRows(): HTMLElement[] {
  const table = screen.getByRole('table', { name: /Direction is relative to this account/ });
  return within(table).getAllByRole('row').slice(1);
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

  it('shows transfers with direction relative to this account, in served order', async () => {
    setup();
    await open();
    const [out, inbound] = transferRows();
    expect(out).toHaveTextContent('DR');
    expect(out).toHaveTextContent('Debit (out)');
    expect(out).toHaveTextContent('−$3.00');
    expect(out).toHaveTextContent('INV-1');
    expect(within(out!).getByRole('rowheader')).toHaveTextContent('2');
    expect(within(out!).getByRole('link')).toHaveAttribute('href', `/accounts/${OTHER}`);
    expect(within(out!).getByRole('link')).toHaveTextContent('22222222');
    expect(inbound).toHaveTextContent('CR');
    expect(inbound).toHaveTextContent('Credit (in)');
    expect(inbound).toHaveTextContent('+$10.00');
    expect(within(inbound!).getByRole('link')).toHaveAttribute('href', `/accounts/${OTHER}`);
  });

  it('conveys direction in words for screen readers, not just the sign', async () => {
    setup();
    await open();
    const [out, inbound] = transferRows();
    expect(out!.querySelector('td.num .visually-hidden')).toHaveTextContent('minus');
    expect(inbound!.querySelector('td.num .visually-hidden')).toHaveTextContent('plus');
  });

  it('has a captioned transfers table with column and row headers', async () => {
    setup();
    await open();
    const table = screen.getByRole('table', { name: /Direction is relative to this account/ });
    expect(within(table).getAllByRole('columnheader')).toHaveLength(7);
    expect(within(table).getAllByRole('rowheader')).toHaveLength(2);
  });

  it('shows the status of a two-phase transfer as glyph and word', async () => {
    setup(DEFAULT, {
      transfers: [
        transfer({
          id: 'p',
          debitAccountId: ME,
          creditAccountId: OTHER,
          flags: {
            linked: false,
            pending: true,
            postPendingTransfer: false,
            voidPendingTransfer: false,
          },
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
