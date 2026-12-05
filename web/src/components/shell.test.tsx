import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FakeEventSource } from '@/test/fake-event-source';
import { mockFetch, transfer, USD } from '@/test/fixtures';
import { renderApp, resetNav } from '@/test/render';
import { expectNoA11yViolations } from '@/test/axe';
import { useNotices } from '@/lib/notices';
import { useReceipt } from '@/lib/receipt';
import { AppShell } from './AppShell';

const BALANCED = { checkedAt: '2026-11-26T08:00:00Z', balanced: true, ledgers: [], accountMismatches: [] };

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
    mockFetch({ 'GET /api/v1/ledgers': { body: [USD] }, 'GET /api/v1/reconciliation': { body: recon } });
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
    expect(within(menu).getByRole('link', { name: 'Pending' })).toHaveAttribute('aria-current', 'page');
    expect(within(menu).getByRole('link', { name: 'Dashboard' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveAttribute('href', '#main');
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main');
    await screen.findByText('Recon ● Balanced');
    await expectNoA11yViolations(container);
  });

  it('shows the F-key legend as ordinary links', () => {
    setup();
    const keys = screen.getByRole('navigation', { name: 'Shortcuts' });
    expect(within(keys).getByRole('link', { name: /New transfer/ })).toHaveAttribute('href', '/transfers/new');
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
    mockFetch({ 'GET /api/v1/ledgers': { body: [USD] }, 'GET /api/v1/reconciliation': { status: 503 } });
    renderApp(<AppShell>x</AppShell>);
    expect(await screen.findByRole('button', { name: /Recon offline/ })).toHaveAttribute('data-state', 'error');
  });

  it('puts notices on the message line: success as status, errors as an alert', async () => {
    setup();
    expect(screen.getByText('READY')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'ok' }));
    expect(within(screen.getByRole('status', { name: '' })).getByText('Saved.')).toBeInTheDocument();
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
    expect(screen.getByRole('button', { name: 'Play tape' })).toHaveAttribute('aria-pressed', 'true');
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
});
