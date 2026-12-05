import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Account, ActivityItem, Reconciliation } from '@/lib/api/models';
import { useNotices } from '@/lib/notices';
import { expectNoA11yViolations } from '@/test/axe';
import { FakeEventSource } from '@/test/fake-event-source';
import {
  USD,
  account,
  mockFetch,
  problemBody,
  sequentialUuids,
  type MockReply,
  type RecordedCall,
} from '@/test/fixtures';
import { renderApp, resetNav } from '@/test/render';
import { Dashboard } from './Dashboard';

const BALANCED: Reconciliation = {
  checkedAt: '2026-11-26T08:00:00Z',
  balanced: true,
  ledgers: [
    {
      ledger: 840,
      debitsPosted: '1050',
      creditsPosted: '1050',
      debitsPending: '200',
      creditsPending: '200',
      balanced: true,
    },
  ],
  accountMismatches: [],
};

const BROKEN: Reconciliation = {
  checkedAt: '2026-11-26T08:00:00Z',
  balanced: false,
  ledgers: [{ ...BALANCED.ledgers[0]!, creditsPosted: '1000', balanced: false }],
  accountMismatches: [
    {
      accountId: '11111111-1111-4111-8111-111111111111',
      field: 'debitsPosted',
      stored: '1050',
      recomputed: '1000',
    },
  ],
};

const ALICE = account({
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Alice wallet',
  code: 10,
  flags: {
    debitsMustNotExceedCredits: true,
    creditsMustNotExceedDebits: false,
    history: true,
    closed: false,
  },
  debitsPosted: '250',
  creditsPosted: '1000',
  debitsPending: '0',
  creditsPending: '50',
});
const BOB = account({
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Bob wallet',
  debitsPosted: '1000',
  creditsPosted: '250',
});

function activity(n: number): ActivityItem {
  return {
    eventId: `e${n}`,
    type: 'transfer.created',
    seq: String(n),
    transferId: null,
    accountId: null,
    amount: '100',
    ledger: 840,
    occurredAt: new Date(Date.UTC(2026, 10, 26, 8, 0, n)).toISOString(),
    summary: `Alice paid Bob ${n}`,
  };
}

type Route = MockReply | ((c: RecordedCall) => MockReply);

/** Shows the notice line, which lives in the app shell, so tests can read it. */
function Notices() {
  const { notices } = useNotices();
  return (
    <ul aria-label="Notices">
      {notices.map((n) => (
        <li key={n.id} data-kind={n.kind}>
          {n.message}
          {n.code ? ` ${n.code}` : ''}
        </li>
      ))}
    </ul>
  );
}

async function open(
  opts: {
    recon?: Reconciliation | 'error';
    accounts?: Account[] | 'error' | Route;
    nextCursor?: string | null;
    post?: Route;
  } = {},
) {
  const recon = opts.recon ?? BALANCED;
  const accounts = opts.accounts ?? [ALICE, BOB];
  const fetch = mockFetch({
    'GET /api/v1/ledgers': { body: [USD, { id: 978, currency: 'EUR', assetScale: 2 }] },
    'GET /api/v1/reconciliation': recon === 'error' ? { status: 500, body: {} } : { body: recon },
    'GET /api/v1/accounts':
      accounts === 'error'
        ? { status: 500, body: {} }
        : Array.isArray(accounts)
          ? { body: { items: accounts, nextCursor: opts.nextCursor ?? null } }
          : accounts,
    ...(opts.post ? { 'POST /api/v1/accounts': opts.post } : {}),
  });
  const user = userEvent.setup();
  const view = renderApp(
    <>
      <Dashboard />
      <Notices />
    </>,
  );
  await waitFor(() => {
    expect(screen.queryByText(/Loading accounts/)).toBeNull();
    expect(screen.queryByText(/Loading reconciliation/)).toBeNull();
  });
  // Ledgers arrive in their own request; amounts render once they do.
  await waitFor(() => expect(fetch.calls.some((c) => c.path === '/api/v1/ledgers')).toBe(true));
  return { ...fetch, user, view };
}

function pane(title: RegExp): HTMLElement {
  return screen.getByRole('region', { name: title });
}

beforeEach(() => {
  resetNav();
  FakeEventSource.reset();
  vi.spyOn(crypto, 'randomUUID').mockImplementation(sequentialUuids() as never);
});

describe('Dashboard', () => {
  it('has no accessibility violations with data', async () => {
    const { view } = await open();
    await screen.findAllByText('$10.50');
    await expectNoA11yViolations(view.container);
  });

  it('has no accessibility violations with mismatches and an open dialog', async () => {
    const { user, view } = await open({ recon: BROKEN });
    await user.click(screen.getByRole('button', { name: 'New account' }));
    await screen.findByRole('dialog', { name: 'New account' });
    await expectNoA11yViolations(view.container);
  });

  it('has no accessibility violations in the error and empty states', async () => {
    const { view } = await open({ recon: 'error', accounts: [] });
    await screen.findByText(/reconciliation check failed/);
    await expectNoA11yViolations(view.container);
  });

  it('links to a new transfer', async () => {
    await open();
    expect(screen.getByRole('link', { name: 'New transfer' })).toHaveAttribute(
      'href',
      '/transfers/new',
    );
  });

  describe('reconciliation', () => {
    it('shows a balanced check with per-ledger totals and when it ran', async () => {
      await open();
      const recon = pane(/Reconciliation/);
      await within(recon).findAllByText('$10.50');
      expect(recon).toHaveTextContent('Balanced');
      expect(recon).toHaveTextContent('Total debits equal total credits');
      expect(recon).toHaveTextContent('Checked 26 Nov 2026, 08:00:00 UTC');
      const totals = within(recon).getByRole('table', { name: /per ledger/ });
      expect(within(totals).getByRole('rowheader')).toHaveTextContent('USD (840)');
      expect(totals).toHaveTextContent('$2.00');
      expect(recon).not.toHaveTextContent('Not balanced');
      expect(within(recon).queryByRole('table', { name: /differ/ })).toBeNull();
    });

    it('lists mismatches with stored and recomputed values when the books do not balance', async () => {
      await open({ recon: BROKEN });
      const recon = pane(/Reconciliation/);
      expect(recon).toHaveTextContent('✕1 mismatch');
      expect(recon).toHaveTextContent('do not add up');
      expect(within(recon).getByRole('table', { name: /per ledger/ })).toHaveTextContent(
        'Mismatch',
      );
      const table = within(recon).getByRole('table', { name: /differ from the recomputed/ });
      expect(table).toHaveTextContent('debitsPosted');
      expect(table).toHaveTextContent('1050');
      expect(table).toHaveTextContent('1000');
      expect(within(table).getByRole('link', { name: '11111111' })).toHaveAttribute(
        'href',
        '/accounts/11111111-1111-4111-8111-111111111111',
      );
    });

    it('says so when the check fails and can check again', async () => {
      const { set, user } = await open({ recon: 'error' });
      const recon = pane(/Reconciliation/);
      await within(recon).findByText(/reconciliation check failed/);
      expect(recon).toHaveTextContent('server_error');
      set('GET /api/v1/reconciliation', { body: BALANCED });
      await user.click(within(recon).getByRole('button', { name: 'Check now' }));
      await waitFor(() => expect(recon).toHaveTextContent('Total debits equal total credits'));
      expect(recon).not.toHaveTextContent('check failed');
    });
  });

  describe('accounts', () => {
    it('shows name, ledger, code, the four counters, net and flags as codes', async () => {
      await open();
      await screen.findAllByText('$10.00');
      const table = screen.getByRole('table', { name: /Accounts\./ });
      const rows = within(table).getAllByRole('row').slice(1);
      expect(rows).toHaveLength(2);
      const alice = rows[0]!;
      expect(within(alice).getByRole('rowheader')).toHaveTextContent('Alice wallet');
      const cells = within(alice)
        .getAllByRole('cell')
        .map((c) => c.textContent?.replace(/\s+/g, ' ').trim());
      expect(cells.slice(0, 2)).toEqual(['840', '10']);
      expect(cells[2]).toBe('$2.50'); // debits posted
      expect(cells[3]).toBe('$0.00'); // debits pending
      expect(cells[4]).toBe('$10.00'); // credits posted
      expect(cells[5]).toBe('$0.50'); // credits pending
      expect(cells[6]).toBe('$7.50pending $0.50'); // net = 1000 - 250; pending net below
      expect(cells[7]).toContain('[DR≤CR]');
      expect(cells[7]).toContain('[HIST]');
      expect(cells[7]).not.toContain('[CLOSED]');
      // The codes are spelled out for screen readers and as a tooltip.
      expect(cells[7]).toContain('Debits must not exceed credits');
      expect(within(alice).getByTitle('Balance history kept')).toBeInTheDocument();
    });

    it('shows a legend for the flag codes and "no flags" in words', async () => {
      await open();
      const accounts = pane(/^Accounts$/);
      expect(accounts).toHaveTextContent('[CLOSED] closed');
      expect(accounts).toHaveTextContent('[CR≤DR] credits must not exceed debits');
      const bob = screen.getByRole('row', { name: /Bob wallet/ });
      expect(bob).toHaveTextContent('No flags');
    });

    it('shows negative nets with a minus sign', async () => {
      await open();
      await screen.findAllByText('$10.00');
      const bob = screen.getByRole('row', { name: /Bob wallet/ });
      const net = within(bob).getAllByRole('cell')[6]!;
      expect(net.firstElementChild).toHaveTextContent('-$7.50');
    });

    it('explains the debit and credit sides', async () => {
      await open();
      expect(pane(/^Accounts$/)).toHaveTextContent('Net = credits posted − debits posted');
      expect(pane(/^Accounts$/)).toHaveTextContent('Pending amounts are holds');
    });

    it('links each name to the account page', async () => {
      await open();
      expect(screen.getByRole('link', { name: 'Alice wallet' })).toHaveAttribute(
        'href',
        '/accounts/11111111-1111-4111-8111-111111111111',
      );
    });

    it('asks for 50 at a time and loads more with the nextCursor', async () => {
      const carol = account({ id: 'z', name: 'Carol wallet' });
      const { calls, user } = await open({
        accounts: (c) =>
          c.query.get('cursor') === 'cursor-1'
            ? { body: { items: [carol], nextCursor: null } }
            : { body: { items: [ALICE, BOB], nextCursor: 'cursor-1' } },
      });
      const first = calls.find((c) => c.path === '/api/v1/accounts');
      expect(first?.query.get('limit')).toBe('50');
      expect(first?.query.has('cursor')).toBe(false);
      await user.click(screen.getByRole('button', { name: 'Load more' }));
      await screen.findByRole('link', { name: 'Carol wallet' });
      expect(screen.getAllByRole('row', { name: /wallet/ })).toHaveLength(3);
      expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
    });

    it('keeps the rows and offers a retry when loading more fails', async () => {
      const { user } = await open({
        accounts: (c) =>
          c.query.get('cursor')
            ? { status: 503, body: {} }
            : { body: { items: [ALICE], nextCursor: 'c1' } },
      });
      await user.click(screen.getByRole('button', { name: 'Load more' }));
      const accounts = pane(/^Accounts$/);
      await within(accounts).findByText(/server had a problem/);
      expect(screen.getByRole('link', { name: 'Alice wallet' })).toBeInTheDocument();
      expect(within(accounts).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    });

    it('shows an empty state', async () => {
      await open({ accounts: [] });
      expect(pane(/^Accounts$/)).toHaveTextContent('No accounts yet');
      expect(screen.queryByRole('table', { name: /Accounts\./ })).toBeNull();
    });

    it('shows an error state with retry', async () => {
      const { set, user } = await open({ accounts: 'error' });
      const accounts = pane(/^Accounts$/);
      expect(accounts).toHaveTextContent('Accounts could not be loaded.');
      expect(within(accounts).getByRole('alert')).toHaveTextContent('server_error');
      set('GET /api/v1/accounts', { body: { items: [ALICE], nextCursor: null } });
      await user.click(within(accounts).getByRole('button', { name: 'Retry' }));
      expect(await screen.findByRole('link', { name: 'Alice wallet' })).toBeInTheDocument();
    });

    it('refreshes on demand', async () => {
      const { calls, user } = await open();
      const before = calls.filter((c) => c.path === '/api/v1/accounts').length;
      await user.click(screen.getByRole('button', { name: /^Refresh/ }));
      await waitFor(() =>
        expect(calls.filter((c) => c.path === '/api/v1/accounts').length).toBe(before + 1),
      );
    });

    it('wraps the table in a focusable, labelled scroll region', async () => {
      await open();
      const region = screen.getByRole('region', { name: 'Accounts, scrollable' });
      expect(region).toHaveAttribute('tabindex', '0');
    });

    it('shows a loading line first', async () => {
      const never = () => new Promise<MockReply>(() => {}) as never;
      mockFetch({ 'GET /api/v1/accounts': never, 'GET /api/v1/reconciliation': never });
      renderApp(<Dashboard />);
      expect(await screen.findByText(/Loading accounts/)).toBeInTheDocument();
      expect(screen.getByText(/Loading reconciliation/)).toBeInTheDocument();
    });
  });

  describe('latest activity', () => {
    it('shows events from the live feed in a polite list, newest first', async () => {
      await open();
      const list = screen.getByRole('list', { name: 'Latest activity' });
      expect(list).toHaveAttribute('aria-live', 'polite');
      expect(await screen.findByText(/No activity yet/)).toBeInTheDocument();
      expect(FakeEventSource.last.url).toBe('/api/v1/activity/stream');
      act(() => FakeEventSource.last.open());
      expect(screen.getByText(/Feed: ● Live/)).toBeInTheDocument();
      act(() => FakeEventSource.last.emit('activity', JSON.stringify(activity(1))));
      act(() => FakeEventSource.last.emit('activity', JSON.stringify(activity(2))));
      const items = within(list).getAllByRole('listitem');
      expect(items[0]).toHaveTextContent('Alice paid Bob 2');
      expect(screen.queryByText(/No activity yet/)).toBeNull();
      expect(screen.getByRole('link', { name: 'Full feed' })).toHaveAttribute('href', '/activity');
    });

    it('keeps only the latest few items', async () => {
      await open();
      act(() => FakeEventSource.last.open());
      for (let n = 1; n <= 10; n++) {
        act(() => FakeEventSource.last.emit('activity', JSON.stringify(activity(n))));
      }
      expect(
        within(screen.getByRole('list', { name: 'Latest activity' })).getAllByRole('listitem'),
      ).toHaveLength(6);
    });

    it('shows the reconnecting status', async () => {
      await open();
      act(() => {
        FakeEventSource.last.open();
        FakeEventSource.last.transientError();
      });
      expect(screen.getByText(/Reconnecting/)).toBeInTheDocument();
    });
  });

  describe('new account dialog', () => {
    async function openDialog(opts: Parameters<typeof open>[0] = {}) {
      const ctx = await open(opts);
      await ctx.user.click(screen.getByRole('button', { name: 'New account' }));
      const dialog = await screen.findByRole('dialog', { name: 'New account' });
      return { ...ctx, dialog };
    }

    async function fill(user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement) {
      await user.type(within(dialog).getByLabelText('Name'), 'Carol wallet');
      const code = within(dialog).getByLabelText('Code');
      await user.clear(code);
      await user.type(code, '7');
      await user.click(within(dialog).getByLabelText(/Keep balance history/));
    }

    const posts = (calls: RecordedCall[]) => calls.filter((c) => c.method === 'POST');

    it('is a native dialog that takes focus and gives it back', async () => {
      const { dialog, user } = await openDialog();
      expect(dialog.tagName).toBe('DIALOG');
      expect(dialog).toHaveClass('terminal-dialog');
      expect(within(dialog).getByLabelText('Name')).toHaveFocus();
      await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.getByRole('button', { name: 'New account' })).toHaveFocus();
    });

    it('closes with Escape or the Close key', async () => {
      const { dialog, user } = await openDialog();
      fireEvent.keyDown(dialog, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).toBeNull();
      await user.click(screen.getByRole('button', { name: 'New account' }));
      const again = await screen.findByRole('dialog');
      await user.click(within(again).getByRole('button', { name: /^Close/ }));
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('validates before sending, with errors tied to the fields', async () => {
      const { dialog, user, calls } = await openDialog();
      await user.click(within(dialog).getByRole('button', { name: 'Create account' }));
      expect(posts(calls)).toHaveLength(0);
      const name = within(dialog).getByLabelText('Name');
      expect(name).toHaveAttribute('aria-invalid', 'true');
      expect(name).toHaveAccessibleDescription(/1 to 100 characters\. Name is required\./);
      expect(name).toHaveFocus();

      await user.type(name, 'x'.repeat(101));
      const code = within(dialog).getByLabelText('Code');
      await user.clear(code);
      await user.type(code, '70000');
      expect(name).toHaveAccessibleDescription(/at most 100 characters/);
      expect(code).toHaveAccessibleDescription(/at most 65535/);
      await user.clear(code);
      await user.type(code, '0');
      expect(code).toHaveAccessibleDescription(/at least 1/);
      await user.clear(code);
      expect(code).toHaveAccessibleDescription(/Code is required/);
    });

    it('shows a field error only after the field is left', async () => {
      const { dialog, user } = await openDialog();
      const name = within(dialog).getByLabelText('Name');
      expect(name).not.toHaveAttribute('aria-invalid');
      await user.tab();
      expect(name).toHaveAttribute('aria-invalid', 'true');
    });

    it('preselects the first ledger and offers the loaded ledgers', async () => {
      const { dialog, user } = await openDialog();
      const select = within(dialog).getByLabelText<HTMLSelectElement>('Ledger');
      expect(select.value).toBe('840');
      expect(within(select).getByRole('option', { name: 'USD (840)' })).toBeInTheDocument();
      await user.selectOptions(select, 'EUR (978)');
      expect(select.value).toBe('978');
    });

    it('creates with a client UUID (201), closes, prepends the account and notifies', async () => {
      const carol = account({ id: '00000000-0000-4000-8000-000000000001', name: 'Carol wallet' });
      const { dialog, user, calls } = await openDialog({ post: { status: 201, body: carol } });
      await fill(user, dialog);
      await user.click(within(dialog).getByRole('button', { name: 'Create account' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(posts(calls)[0]?.body).toEqual({
        id: '00000000-0000-4000-8000-000000000001',
        ledger: 840,
        code: 7,
        name: 'Carol wallet',
        flags: {
          debitsMustNotExceedCredits: false,
          creditsMustNotExceedDebits: false,
          history: true,
        },
      });
      const rows = screen.getAllByRole('row', { name: /wallet/ });
      expect(rows[0]).toHaveTextContent('Carol wallet');
      expect(rows).toHaveLength(3);
      const notice = screen.getByRole('list', { name: 'Notices' }).querySelector('li');
      expect(notice).toHaveAttribute('data-kind', 'success');
      expect(notice).toHaveTextContent('Account "Carol wallet" created. created');
      // The books are checked again after a write.
      await waitFor(() =>
        expect(calls.filter((c) => c.path === '/api/v1/reconciliation').length).toBe(2),
      );
    });

    it('reports a 200 replay as "already existed" and does not list it twice', async () => {
      const { dialog, user } = await openDialog({ post: { status: 200, body: ALICE } });
      await fill(user, dialog);
      await user.click(within(dialog).getByRole('button', { name: 'Create account' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      const notice = screen.getByRole('list', { name: 'Notices' }).querySelector('li');
      expect(notice).toHaveAttribute('data-kind', 'info');
      expect(notice).toHaveTextContent('already existed');
      expect(notice).toHaveTextContent('exists');
      const rows = screen.getAllByRole('row', { name: /wallet/ });
      expect(rows).toHaveLength(2);
      expect(rows[0]).toHaveTextContent('Alice wallet');
    });

    it('handles a 409 conflict and lets the user choose a new id', async () => {
      const { dialog, user, calls } = await openDialog({
        post: {
          status: 409,
          body: problemBody('exists_with_different_fields', 409, { detail: 'name' }),
        },
      });
      await fill(user, dialog);
      await user.click(within(dialog).getByRole('button', { name: 'Create account' }));
      await within(dialog).findByText('Conflict');
      expect(dialog).toHaveTextContent('different details');
      expect(within(dialog).getByRole('alert')).toHaveTextContent('exists_with_different_fields');
      expect(dialog).not.toHaveTextContent('Safe to retry');
      await user.click(within(dialog).getByRole('button', { name: 'Use a new id' }));
      expect(dialog).toHaveTextContent('00000000-0000-4000-8000-000000000002');
      expect(dialog).not.toHaveTextContent('Conflict');
      await user.click(within(dialog).getByRole('button', { name: 'Create account' }));
      await waitFor(() => expect(posts(calls)).toHaveLength(2));
      expect((posts(calls)[1]?.body as { id: string }).id).toBe(
        '00000000-0000-4000-8000-000000000002',
      );
    });

    it('reuses the same id when retrying after a network error', async () => {
      const { dialog, user, calls } = await openDialog();
      vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
      );
      await fill(user, dialog);
      await user.click(within(dialog).getByRole('button', { name: 'Create account' }));
      await within(dialog).findByText(/Safe to retry/);
      expect(dialog).toHaveTextContent('Account not created');
      expect(dialog).toHaveTextContent('network_error');
      const fetchMock = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
      await user.click(within(dialog).getByRole('button', { name: 'Create account' }));
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      const ids = fetchMock.mock.calls.map(
        (c) => (JSON.parse((c[1] as RequestInit).body as string) as { id: string }).id,
      );
      expect(ids[0]).toBe(ids[1]);
      expect(ids[0]).toBe('00000000-0000-4000-8000-000000000001');
      expect(posts(calls)).toHaveLength(0);
    });

    it('shows server field errors on the matching field', async () => {
      const { dialog, user } = await openDialog({
        post: {
          status: 400,
          body: problemBody('invalid_request', 400, {
            errors: [{ field: 'name', message: 'must not be blank' }],
          }),
        },
      });
      await fill(user, dialog);
      await user.click(within(dialog).getByRole('button', { name: 'Create account' }));
      await within(dialog).findByText('must not be blank');
      expect(within(dialog).getByLabelText('Name')).toHaveAttribute('aria-invalid', 'true');
    });
  });
});
