import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FakeEventSource } from '@/test/fake-event-source';
import { account, mockFetch, transfer, USD } from '@/test/fixtures';
import { renderApp, resetNav, router } from '@/test/render';
import { expectNoA11yViolations } from '@/test/axe';
import { inflight, WAIT_DELAY_MS } from '@/lib/inflight';
import { useEditMode } from '@/lib/mode';
import { useNotices } from '@/lib/notices';
import { useReceipt } from '@/lib/receipt';
import { AppShell } from './AppShell';

const BALANCED = {
  checkedAt: '2026-11-26T08:00:00Z',
  balanced: true,
  ledgers: [],
  accountMismatches: [],
};

function activity(n: number) {
  return JSON.stringify({
    eventId: `e${n}`,
    type: 'transfer.created',
    seq: String(n),
    transferId: `t${n}`,
    accountId: null,
    amount: '1050',
    ledger: 840,
    occurredAt: new Date(Date.UTC(2026, 10, 26, 8, 0, n)).toISOString(),
    summary: `Transfer ${n}`,
  });
}

function Buttons() {
  const n = useNotices();
  const r = useReceipt();
  return (
    <>
      <button onClick={() => n.success('Saved.', 'created')}>ok</button>
      <button onClick={() => n.error('Not enough credits.', 'exceeds_credits')}>bad</button>
      <button onClick={() => r.print(transfer({ reference: 'INV-7' }))}>print</button>
    </>
  );
}

describe('AppShell', () => {
  beforeEach(() => {
    FakeEventSource.reset();
    resetNav('/transfers/pending');
    window.localStorage.clear();
  });

  function setup(recon: object = BALANCED) {
    mockFetch({
      'GET /api/v1/ledgers': { body: [USD] },
      'GET /api/v1/reconciliation': { body: recon },
    });
    return renderApp(
      <AppShell>
        <h1>Page</h1>
        <Buttons />
      </AppShell>,
    );
  }

  it('marks the current menu item and has a skip link and main landmark', async () => {
    const { container } = setup();
    const menu = screen.getByRole('navigation', { name: 'Main' });
    expect(within(menu).getByRole('link', { name: 'Pending' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(menu).getByRole('link', { name: 'Dashboard' })).not.toHaveAttribute(
      'aria-current',
    );
    expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveAttribute('href', '#main');
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main');
    await screen.findByText('Recon ● Balanced');
    await expectNoA11yViolations(container);
  });

  it('shows the F-key legend as ordinary links', () => {
    setup();
    const keys = screen.getByRole('navigation', { name: 'Shortcuts' });
    expect(within(keys).getByRole('link', { name: /New transfer/ })).toHaveAttribute(
      'href',
      '/transfers/new',
    );
  });

  it('shows a mismatch light with the count, and re-checks on click', async () => {
    let calls = 0;
    mockFetch({
      'GET /api/v1/ledgers': { body: [USD] },
      'GET /api/v1/reconciliation': () => {
        calls++;
        return {
          body: {
            ...BALANCED,
            balanced: false,
            accountMismatches: [
              { accountId: 'a', field: 'debitsPosted', stored: '1', recomputed: '2' },
              { accountId: 'b', field: 'creditsPosted', stored: '1', recomputed: '2' },
            ],
          },
        };
      },
    });
    renderApp(<AppShell>x</AppShell>);
    const light = await screen.findByRole('button', { name: /Recon ✕ 2 mismatches/ });
    expect(light).toHaveAttribute('data-state', 'mismatch');
    await userEvent.click(light);
    await vi.waitFor(() => expect(calls).toBe(2));
  });

  it('says when reconciliation cannot be reached', async () => {
    mockFetch({
      'GET /api/v1/ledgers': { body: [USD] },
      'GET /api/v1/reconciliation': { status: 503 },
    });
    renderApp(<AppShell>x</AppShell>);
    expect(await screen.findByRole('button', { name: /Recon offline/ })).toHaveAttribute(
      'data-state',
      'error',
    );
  });

  it('puts notices on the message line: success as status, errors as an alert', async () => {
    setup();
    expect(screen.getByText('READY', { selector: '.msgline__idle' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'ok' }));
    expect(
      within(screen.getByRole('status', { name: '' })).getByText('Saved.'),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'bad' }));
    const alert = screen.getAllByRole('alert').find((a) => a.textContent?.includes('Not enough'));
    expect(alert).toHaveTextContent('Error: Not enough credits.exceeds_credits');
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText(/Not enough credits/)).not.toBeInTheDocument();
  });

  it('runs the ticker from the shared feed and can pause it', async () => {
    setup();
    act(() => {
      FakeEventSource.last.open();
      FakeEventSource.last.emit('activity', activity(1));
    });
    expect(screen.getAllByText('Transfer 1').length).toBeGreaterThan(0);
    expect(screen.getByText(/Feed: ● Live/)).toBeInTheDocument();
    const pause = screen.getByRole('button', { name: 'Pause tape' });
    await userEvent.click(pause);
    expect(screen.getByRole('button', { name: 'Play tape' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('shows the feed as offline when the stream drops', () => {
    setup();
    act(() => FakeEventSource.last.transientError());
    expect(screen.getByText(/Feed: ✕ Reconnecting/)).toBeInTheDocument();
  });

  it('prints a receipt, focuses its tear-off key and returns focus when torn', async () => {
    setup();
    const print = screen.getByRole('button', { name: 'print' });
    await userEvent.click(print);
    const receipt = await screen.findByRole('region', { name: 'Ledger/Core receipt' });
    expect(receipt).toHaveTextContent('$10.50');
    expect(receipt).toHaveTextContent('INV-7');
    const tear = within(receipt).getByRole('button', { name: 'Tear off receipt' });
    expect(tear).toHaveFocus();
    await expectNoA11yViolations(receipt);
    await userEvent.click(tear);
    expect(screen.queryByRole('region', { name: 'Ledger/Core receipt' })).not.toBeInTheDocument();
    expect(print).toHaveFocus();
  });

  it('closes the receipt on Escape', async () => {
    setup();
    await userEvent.click(screen.getByRole('button', { name: 'print' }));
    await screen.findByRole('region', { name: 'Ledger/Core receipt' });
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('region', { name: 'Ledger/Core receipt' })).not.toBeInTheDocument();
  });

  it('toggles the screen effect and remembers the choice', async () => {
    const { container } = setup();
    const frame = container.querySelector('.crt');
    expect(frame).toHaveAttribute('data-crt', 'on');
    await userEvent.click(screen.getByRole('button', { name: /Screen effect on/ }));
    expect(frame).toHaveAttribute('data-crt', 'off');
    expect(window.localStorage.getItem('ledger.crt')).toBe('off');
  });

  it('restores a saved screen-effect preference', () => {
    window.localStorage.setItem('ledger.crt', 'off');
    const { container } = setup();
    expect(container.querySelector('.crt')).toHaveAttribute('data-crt', 'off');
  });

  describe('mode indicator', () => {
    const mode = (m: string) => screen.getByRole('group', { name: `System mode: ${m}` });

    it('is READY by default, with SSE and RECON flags as text', async () => {
      setup();
      await screen.findByText('Recon ● Balanced');
      expect(mode('READY')).toHaveTextContent('READY');
      expect(mode('READY')).toHaveTextContent(/SSE.*not connected/);
      act(() => FakeEventSource.last.open());
      expect(mode('READY')).toHaveTextContent(/SSE ● connected/);
      expect(mode('READY')).toHaveTextContent(/RECON ● balanced/);
      expect(mode('READY')).not.toHaveAttribute('aria-live');
    });

    it('says WAIT only after requests stay in flight for a moment', async () => {
      setup();
      await screen.findByText('Recon ● Balanced');
      vi.useFakeTimers();
      act(() => inflight.begin());
      act(() => vi.advanceTimersByTime(WAIT_DELAY_MS - 50));
      expect(mode('READY')).toBeInTheDocument();
      act(() => vi.advanceTimersByTime(50));
      expect(mode('WAIT')).toBeInTheDocument();
      act(() => inflight.end());
      expect(mode('READY')).toBeInTheDocument();
    });

    it('says ERR while an error notice is the newest one shown', async () => {
      setup();
      await userEvent.click(screen.getByRole('button', { name: 'bad' }));
      expect(mode('ERR')).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
      expect(mode('READY')).toBeInTheDocument();
    });

    it('says EDIT while a form reports unsaved edits', () => {
      function Dirty() {
        useEditMode(true);
        return null;
      }
      mockFetch({
        'GET /api/v1/ledgers': { body: [USD] },
        'GET /api/v1/reconciliation': { body: BALANCED },
      });
      const { unmount } = renderApp(
        <AppShell>
          <Dirty />
        </AppShell>,
      );
      expect(mode('EDIT')).toBeInTheDocument();
      unmount();
    });

    it('flags a reconciliation mismatch', async () => {
      setup({ ...BALANCED, balanced: false, accountMismatches: [] });
      await screen.findByRole('button', { name: /Recon ✕/ });
      expect(mode('READY')).toHaveTextContent(/RECON ✕ mismatched/);
    });
  });

  describe('command line', () => {
    const alice = account({ id: '11111111-1111-4111-8111-111111111111', name: 'Alice wallet' });
    const alpha = account({ id: '22222222-2222-4222-8222-222222222222', name: 'Alpha fund' });
    const bob = account({ id: '33333333-3333-4333-8333-333333333333', name: 'Bob' });

    function setupCmd() {
      mockFetch({
        'GET /api/v1/ledgers': { body: [USD] },
        'GET /api/v1/reconciliation': { body: BALANCED },
        'GET /api/v1/accounts': { body: { items: [alice, alpha, bob], nextCursor: null } },
      });
      return renderApp(
        <AppShell>
          <h1>Page</h1>
        </AppShell>,
      );
    }

    const box = () => screen.getByRole('combobox', { name: 'Command' });

    it.each([
      ['pend', '/transfers/pending'],
      ['100', '/'],
      ['XFER', '/transfers/new'],
      ['act', '/activity'],
    ])('runs %s', async (cmd, href) => {
      setupCmd();
      await userEvent.type(box(), `${cmd}{Enter}`);
      expect(router.push).toHaveBeenCalledWith(href);
      expect(box()).toHaveValue('');
    });

    it('fills a transfer from name prefixes, using GO', async () => {
      setupCmd();
      await userEvent.type(box(), 'xfer ali bob');
      await userEvent.click(screen.getByRole('button', { name: 'GO' }));
      await vi.waitFor(() =>
        expect(router.push).toHaveBeenCalledWith(`/transfers/new?from=${alice.id}&to=${bob.id}`),
      );
    });

    it('offers a listbox when ACCT matches several accounts', async () => {
      const { container } = setupCmd();
      await userEvent.type(box(), 'acct al{Enter}');
      const list = await screen.findByRole('listbox', { name: 'Matching accounts' });
      const options = within(list).getAllByRole('option');
      expect(options).toHaveLength(2);
      expect(box()).toHaveAttribute('aria-expanded', 'true');
      expect(box()).toHaveAttribute('aria-activedescendant', options[0]?.id);
      await expectNoA11yViolations(container);
      await userEvent.keyboard('{ArrowDown}{Enter}');
      expect(router.push).toHaveBeenCalledWith(`/accounts/${alpha.id}`);
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    });

    it('goes straight to a uniquely named account', async () => {
      setupCmd();
      await userEvent.type(box(), 'ACCT bob{Enter}');
      await vi.waitFor(() => expect(router.push).toHaveBeenCalledWith(`/accounts/${bob.id}`));
    });

    it('reports an unknown command on the message line', async () => {
      setupCmd();
      await userEvent.type(box(), 'foo{Enter}');
      const alert = screen.getAllByRole('alert').find((a) => a.textContent?.includes('Unknown'));
      expect(alert).toHaveTextContent('Unknown command: FOO. Type HELP.');
      expect(box()).toHaveAttribute('aria-invalid', 'true');
      expect(router.push).not.toHaveBeenCalled();
    });

    it('shows the command list on HELP and clears with Cancel', async () => {
      setupCmd();
      await userEvent.type(box(), 'help{Enter}');
      const help = screen.getByRole('region', { name: 'Commands' });
      expect(help).toHaveTextContent('ACCT <name or id>');
      await userEvent.type(box(), 'pe');
      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(box()).toHaveValue('');
      expect(box()).toHaveFocus();
      expect(screen.queryByRole('region', { name: 'Commands' })).not.toBeInTheDocument();
    });

    it('passes axe with the command line and mode indicator', async () => {
      const { container } = setupCmd();
      await screen.findByText('Recon ● Balanced');
      expect(screen.getByRole('form', { name: 'Command line' })).toBeInTheDocument();
      await expectNoA11yViolations(container);
    });
  });
});
