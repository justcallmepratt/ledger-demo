import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ReceiptDock } from '@/components/Receipt';
import type { Transfer } from '@/lib/api/models';
import { useNotices } from '@/lib/notices';
import { expectNoA11yViolations } from '@/test/axe';
import {
  USD,
  mockFetch,
  problemBody,
  sequentialUuids,
  transfer,
  type RecordedCall,
} from '@/test/fixtures';
import { renderApp, resetNav } from '@/test/render';
import { PendingTransfers } from './PendingTransfers';
import { buildResolution, isStaleHold } from './resolution';

const NOW = Date.parse('2026-11-26T08:00:00Z');
const P1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const P2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const P3 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

function pending(id: string, over: Partial<Transfer> = {}): Transfer {
  return transfer({
    id,
    amount: '1050',
    flags: { linked: false, pending: true, postPendingTransfer: false, voidPendingTransfer: false },
    pendingStatus: 'PENDING',
    timeoutSeconds: 90,
    expiresAt: new Date(NOW + 90_000).toISOString(),
    ...over,
  });
}

function NoticeProbe() {
  const { notices } = useNotices();
  return (
    <ul aria-label="notices">
      {notices.map((n) => (
        <li key={n.id}>
          {n.message} [{n.code}]
        </li>
      ))}
    </ul>
  );
}

type PostReply = { status: number; body: unknown } | 'network';

/** Mounts the screen with a first page of `items`; POST replies are taken from `posts` in order. */
async function open(items: Transfer[], nextCursor: string | null = null, posts: PostReply[] = []) {
  const queue = [...posts];
  const fetch = mockFetch({
    'GET /api/v1/ledgers': { body: [USD] },
    'GET /api/v1/transfers': (call: RecordedCall) =>
      call.query.get('cursor') === 'next'
        ? { body: { items: [pending(P3)], nextCursor: null } }
        : { body: { items, nextCursor } },
    'POST /api/v1/transfers': () => {
      const reply = queue.shift() ?? { status: 201, body: transfer() };
      if (reply === 'network') throw new TypeError('Failed to fetch');
      return reply;
    },
  });
  const view = renderApp(
    <>
      <PendingTransfers />
      <NoticeProbe />
      <ReceiptDock />
    </>,
  );
  await screen.findByText(/Pending transfers, newest first|Nothing is pending|could not be loaded/);
  // Ledgers load in parallel; amounts render as "$10.50" once they are in.
  if (items.length > 0) await screen.findAllByText('$10.50');
  return { ...fetch, ...view };
}

function row(id: string): HTMLElement {
  const r = document.querySelector<HTMLElement>(`tr[data-id="${id}"]`);
  if (!r) throw new Error(`no row for ${id}`);
  return r;
}

function key(root: HTMLElement, name: RegExp): HTMLButtonElement {
  return within(root).getByRole('button', { name }) as HTMLButtonElement;
}

function posts(calls: RecordedCall[]): RecordedCall[] {
  return calls.filter((c) => c.method === 'POST');
}

function setAmount(value: string) {
  fireEvent.change(screen.getByLabelText(/Amount to post/), { target: { value } });
}

function submit() {
  fireEvent.submit(within(screen.getByRole('dialog')).getByRole('button', { name: /transfer$/ }));
}

function tick(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

beforeEach(() => {
  resetNav('/transfers/pending');
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(NOW);
  vi.spyOn(crypto, 'randomUUID').mockImplementation(sequentialUuids() as never);
});

describe('PendingTransfers', () => {
  it('has no detectable accessibility violations (blotter and dialog)', async () => {
    const { container } = await open([pending(P1), pending(P2, { expiresAt: null })]);
    await expectNoA11yViolations(container);
    fireEvent.click(key(row(P1), /^Post/));
    await expectNoA11yViolations(container);
  });

  it('has no accessibility violations when empty or failing', async () => {
    const { container } = await open([]);
    expect(screen.getByText(/Nothing is pending/)).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('shows an error with the code and retries the load', async () => {
    const fetch = mockFetch({
      'GET /api/v1/ledgers': { body: [USD] },
      'GET /api/v1/transfers': { status: 500, body: {} },
    });
    const { container } = renderApp(<PendingTransfers />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('server_error');
    expect(screen.getByText(/could not be loaded/)).toBeInTheDocument();
    await expectNoA11yViolations(container);
    fetch.set('GET /api/v1/transfers', { body: { items: [], nextCursor: null } });
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText(/Nothing is pending/)).toBeInTheDocument();
    const lists = fetch.calls.filter((c) => c.path === '/api/v1/transfers');
    expect(lists).toHaveLength(2);
  });

  it('asks only for pending transfers, 50 at a time', async () => {
    const { calls } = await open([pending(P1)]);
    const list = calls.find((c) => c.path === '/api/v1/transfers');
    expect(list?.query.get('pendingStatus')).toBe('PENDING');
    expect(list?.query.get('limit')).toBe('50');
  });

  it('renders a captioned blotter with column and row headers, amounts and account links', async () => {
    await open([pending(P1, { reference: 'INV-7' })]);
    const table = screen.getByRole('table', { name: /Pending transfers, newest first/ });
    expect(within(table).getAllByRole('columnheader')).toHaveLength(6);
    expect(within(table).getAllByRole('rowheader')).toHaveLength(1);
    const r = row(P1);
    expect(r).toHaveTextContent('aaaaaaaa');
    expect(r).toHaveTextContent('INV-7');
    expect(within(r).getByText('$10.50').closest('td')).toHaveClass('num');
    const links = within(r).getAllByRole('link');
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '/accounts/11111111-1111-4111-8111-111111111111',
      '/accounts/22222222-2222-4222-8222-222222222222',
    ]);
    expect(r).toHaveTextContent('26 Nov 2026, 08:05:00 UTC');
  });

  describe('countdown', () => {
    it('counts down to expiresAt every second, as plain text (not a live region)', async () => {
      await open([pending(P1)]);
      const cell = () => row(P1).querySelector('.countdown');
      expect(cell()).toHaveTextContent('1m 30s');
      expect(cell()?.closest('[aria-live]')).toBeNull();
      tick(1000);
      expect(cell()).toHaveTextContent('1m 29s');
      tick(29_000);
      expect(cell()).toHaveTextContent('1m 00s');
    });

    it('flags the last minute, then marks the hold expired and disables its keys', async () => {
      await open([pending(P1)]);
      tick(31_000);
      expect(row(P1).querySelector('.countdown')).toHaveAttribute('data-soon', 'true');
      tick(60_000);
      const r = row(P1);
      expect(r).toHaveTextContent('○Expired');
      expect(r.querySelector('.countdown')).toBeNull();
      expect(key(r, /^Post/)).toBeDisabled();
      expect(key(r, /^Void/)).toBeDisabled();
    });

    it('shows "No expiry" when there is no timeout', async () => {
      await open([pending(P1, { expiresAt: null, timeoutSeconds: 0 })]);
      expect(row(P1)).toHaveTextContent('No expiry');
      expect(key(row(P1), /^Post/)).toBeEnabled();
    });

    it('stops its timer when unmounted', async () => {
      const { unmount } = await open([pending(P1)]);
      unmount();
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  describe('post', () => {
    it('posts the full amount as a new transfer, prints the receipt and removes the row', async () => {
      const posted = transfer({
        id: '00000000-0000-4000-8000-000000000001',
        pendingId: P1,
        flags: {
          linked: false,
          pending: false,
          postPendingTransfer: true,
          voidPendingTransfer: false,
        },
      });
      const { calls } = await open([pending(P1), pending(P2)], null, [
        { status: 201, body: posted },
      ]);
      fireEvent.click(key(row(P1), /^Post/));
      const dialog = screen.getByRole('dialog', { name: 'Post pending transfer' });
      expect(dialog).toHaveTextContent('$10.50');
      submit();
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(posts(calls)[0]?.body).toEqual({
        id: '00000000-0000-4000-8000-000000000001',
        pendingId: P1,
        amount: '0',
        flags: { postPendingTransfer: true, voidPendingTransfer: false },
      });
      expect(document.querySelectorAll('tbody tr')).toHaveLength(1);
      expect(document.querySelector(`tr[data-id="${P1}"]`)).toBeNull();
      expect(screen.getByRole('list', { name: 'notices' })).toHaveTextContent(
        'Transfer aaaaaaaa posted. [created]',
      );
      const receipt = screen.getByRole('region', { name: 'Ledger/Core receipt' });
      expect(receipt).toHaveTextContent('Post');
      expect(receipt).toHaveTextContent('00000000');
    });

    it('posts a partial amount in minor units', async () => {
      const { calls } = await open([pending(P1)]);
      fireEvent.click(key(row(P1), /^Post/));
      setAmount('5.25');
      submit();
      await waitFor(() => expect(posts(calls)).toHaveLength(1));
      expect((posts(calls)[0]?.body as { amount: string }).amount).toBe('525');
    });

    it.each([
      ['abc', 'Use digits'],
      ['1.234', '2 decimal places'],
      ['10.51', 'more than the $10.50 held'],
      ['-1', 'Use digits'],
      ['0', 'greater than zero'],
    ])('rejects partial amount %j without sending', async (value, message) => {
      const { calls, container } = await open([pending(P1)]);
      fireEvent.click(key(row(P1), /^Post/));
      setAmount(value);
      submit();
      const input = screen.getByLabelText(/Amount to post/);
      expect(input).toHaveAttribute('aria-invalid', 'true');
      expect(input.getAttribute('aria-describedby')).toContain('pa-amount-error');
      expect(document.getElementById('pa-amount-error')).toHaveTextContent(message);
      expect(posts(calls)).toHaveLength(0);
      await expectNoA11yViolations(container);
      setAmount('1');
      expect(input).not.toHaveAttribute('aria-invalid');
    });

    it('accepts exactly the held amount', async () => {
      const { calls } = await open([pending(P1)]);
      fireEvent.click(key(row(P1), /^Post/));
      setAmount('10.50');
      submit();
      await waitFor(() => expect(posts(calls)).toHaveLength(1));
      expect((posts(calls)[0]?.body as { amount: string }).amount).toBe('1050');
    });

    it('announces a 200 replay as already posted', async () => {
      await open([pending(P1)], null, [{ status: 200, body: transfer() }]);
      fireEvent.click(key(row(P1), /^Post/));
      submit();
      expect(
        await screen.findByText('Transfer aaaaaaaa was already posted. [exists]'),
      ).toBeInTheDocument();
      expect(document.querySelector('tbody tr')).toBeNull();
    });
  });

  describe('void', () => {
    it('voids with a different id from a post, amount 0 and the void flag', async () => {
      const { calls } = await open([pending(P1), pending(P2)]);
      fireEvent.click(key(row(P1), /^Post/));
      submit();
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

      fireEvent.click(key(row(P2), /^Void/));
      expect(screen.getByRole('dialog', { name: 'Void pending transfer' })).toBeInTheDocument();
      expect(screen.queryByLabelText(/Amount to post/)).toBeNull();
      submit();
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(posts(calls)[1]?.body).toEqual({
        id: '00000000-0000-4000-8000-000000000002',
        pendingId: P2,
        amount: '0',
        flags: { postPendingTransfer: false, voidPendingTransfer: true },
      });
      expect(document.querySelector('tbody tr')).toBeNull();
      expect(screen.getByText(/Nothing is pending/)).toBeInTheDocument();
      expect(screen.getByText('Transfer bbbbbbbb voided. [created]')).toBeInTheDocument();
    });

    it('treats a 200 replay as already voided, removes the row and prints no receipt', async () => {
      await open([pending(P1)], null, [{ status: 200, body: transfer() }]);
      fireEvent.click(key(row(P1), /^Void/));
      submit();
      expect(
        await screen.findByText('Transfer aaaaaaaa was already voided. [exists]'),
      ).toBeInTheDocument();
      expect(document.querySelector('tbody tr')).toBeNull();
      expect(screen.queryByRole('region', { name: 'Ledger/Core receipt' })).toBeNull();
    });
  });

  describe('idempotency and errors', () => {
    it('reuses the action id when retrying after a network error', async () => {
      const { calls, container } = await open([pending(P1)], null, ['network']);
      fireEvent.click(key(row(P1), /^Post/));
      submit();
      const dialog = screen.getByRole('dialog');
      await within(dialog).findByText('network_error');
      expect(dialog).toHaveTextContent('Not posted.');
      expect(dialog).toHaveTextContent('Safe to retry');
      expect(dialog).toHaveTextContent('00000000-0000-4000-8000-000000000001');
      await expectNoA11yViolations(container);
      submit();
      await waitFor(() => expect(posts(calls)).toHaveLength(2));
      const [a, b] = posts(calls) as [RecordedCall, RecordedCall];
      expect((b.body as { id: string }).id).toBe((a.body as { id: string }).id);
    });

    it('reuses the id after closing and reopening the dialog with the same input', async () => {
      const { calls } = await open([pending(P1)], null, ['network']);
      fireEvent.click(key(row(P1), /^Void/));
      submit();
      await within(screen.getByRole('dialog')).findByText('network_error');
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      fireEvent.click(key(row(P1), /^Void/));
      submit();
      await waitFor(() => expect(posts(calls)).toHaveLength(2));
      const ids = posts(calls).map((c) => (c.body as { id: string }).id);
      expect(ids[1]).toBe(ids[0]);
    });

    it('uses a fresh id when the partial amount changes, and the old id again if restored', async () => {
      const { calls } = await open([pending(P1)], null, ['network', 'network']);
      fireEvent.click(key(row(P1), /^Post/));
      const dialog = screen.getByRole('dialog');
      setAmount('1');
      submit();
      await within(dialog).findByText('network_error');
      setAmount('2');
      submit();
      await waitFor(() => expect(posts(calls)).toHaveLength(2));
      await within(dialog).findByText('network_error');
      setAmount('1');
      submit();
      await waitFor(() => expect(posts(calls)).toHaveLength(3));
      const ids = posts(calls).map((c) => (c.body as { id: string }).id);
      expect(ids[1]).not.toBe(ids[0]);
      expect(ids[2]).toBe(ids[0]);
    });

    it.each([
      ['pending_transfer_already_posted', 'already posted'],
      ['pending_transfer_already_voided', 'already voided'],
      ['pending_transfer_expired', 'has expired'],
      ['pending_transfer_not_found', 'does not exist'],
      ['pending_transfer_not_pending', 'not a pending transfer'],
    ])(
      'explains %s in words with the raw code and refreshes the stale list',
      async (code, words) => {
        const { calls } = await open([pending(P1)], null, [
          { status: code.endsWith('not_found') ? 404 : 422, body: problemBody(code, 422) },
        ]);
        fireEvent.click(key(row(P1), /^Post/));
        submit();
        const dialog = screen.getByRole('dialog');
        expect(await within(dialog).findByText(code)).toBeInTheDocument();
        expect(dialog).toHaveTextContent(words);
        expect(dialog).not.toHaveTextContent('Safe to retry');
        await waitFor(() =>
          expect(
            calls.filter((c) => c.method === 'GET' && c.path === '/api/v1/transfers'),
          ).toHaveLength(2),
        );
      },
    );

    it('shows exceeds_pending_transfer_amount in words without refreshing', async () => {
      const { calls } = await open([pending(P1)], null, [
        { status: 422, body: problemBody('exceeds_pending_transfer_amount', 422) },
      ]);
      fireEvent.click(key(row(P1), /^Post/));
      submit();
      const dialog = screen.getByRole('dialog');
      expect(
        await within(dialog).findByText(/more than the pending transfer holds/),
      ).toBeInTheDocument();
      expect(
        calls.filter((c) => c.method === 'GET' && c.path === '/api/v1/transfers'),
      ).toHaveLength(1);
    });
  });

  describe('dialog behaviour', () => {
    it('closes on Escape and on Cancel, returning focus to the opening key', async () => {
      await open([pending(P1)]);
      const opener = key(row(P1), /^Post/);
      opener.focus();
      fireEvent.click(opener);
      const dialog = screen.getByRole('dialog');
      expect(dialog).toHaveAttribute('aria-labelledby');
      expect(document.activeElement).toBe(screen.getByLabelText(/Amount to post/));
      fireEvent.keyDown(dialog, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(document.activeElement).toBe(opener);

      fireEvent.click(opener);
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(document.activeElement).toBe(opener);
    });

    it('closes on the native cancel event', async () => {
      await open([pending(P1)]);
      fireEvent.click(key(row(P1), /^Void/));
      fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  it('loads more with the cursor', async () => {
    const { calls } = await open([pending(P1)], 'next');
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(document.querySelectorAll('tbody tr')).toHaveLength(2));
    expect(
      calls.some((c) => c.path === '/api/v1/transfers' && c.query.get('cursor') === 'next'),
    ).toBe(true);
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('refreshes on demand', async () => {
    const { calls } = await open([pending(P1)]);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh pending transfers' }));
    await waitFor(() =>
      expect(calls.filter((c) => c.path === '/api/v1/transfers')).toHaveLength(2),
    );
  });
});

describe('buildResolution', () => {
  it('builds post and void bodies without account, ledger or code', () => {
    expect(buildResolution('post', 'i', 'p', '5')).toEqual({
      id: 'i',
      pendingId: 'p',
      amount: '5',
      flags: { postPendingTransfer: true, voidPendingTransfer: false },
    });
    expect(buildResolution('void', 'i', 'p', '0').flags).toEqual({
      postPendingTransfer: false,
      voidPendingTransfer: true,
    });
  });

  it('knows which rejections make a row stale', () => {
    expect(isStaleHold('pending_transfer_already_posted')).toBe(true);
    expect(isStaleHold('pending_transfer_expired')).toBe(true);
    expect(isStaleHold('pending_transfer_not_found')).toBe(true);
    expect(isStaleHold('exceeds_pending_transfer_amount')).toBe(false);
    expect(isStaleHold('pending_transfer_has_different_amount')).toBe(false);
  });
});
