import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Transfer } from '@/lib/api/models';
import { useReceipt, type ReceiptNames } from '@/lib/receipt';
import { expectNoA11yViolations } from '@/test/axe';
import { mockFetch, transfer, USD } from '@/test/fixtures';
import { renderApp } from '@/test/render';
import { ReceiptDock, tAccountLines } from './Receipt';

const JPY = { id: 392, currency: 'JPY', assetScale: 0 };

function nth<T>(list: ArrayLike<T>, i: number): T {
  const item = list[i];
  if (item === undefined) throw new Error(`No item ${i}`);
  return item;
}

function Printer({ t, names }: { t: Transfer; names?: ReceiptNames }) {
  const r = useReceipt();
  return (
    <button type="button" onClick={() => r.print(t, names)}>
      print
    </button>
  );
}

async function printReceipt(t: Transfer, names?: ReceiptNames): Promise<HTMLElement> {
  mockFetch({ 'GET /api/v1/ledgers': { body: [USD, JPY] } });
  renderApp(
    <>
      <Printer t={t} names={names} />
      <ReceiptDock />
    </>,
  );
  // Wait for the ledgers to load so amounts are formatted with the ledger's scale.
  await screen.findByRole('button', { name: 'print' });
  await new Promise((r) => setTimeout(r, 0));
  await userEvent.click(screen.getByRole('button', { name: 'print' }));
  return screen.findByRole('region', { name: 'Ledger/Core receipt' });
}

describe('receipt T-accounts', () => {
  it('draws both legs and gives a sentence equivalent with account names', async () => {
    const receipt = await printReceipt(transfer(), { debit: 'Alice wallet', credit: 'Bob wallet' });
    expect(
      within(receipt).getByText(
        'Debit Alice wallet 11111111 10.50 USD; credit Bob wallet 22222222 10.50 USD.',
      ),
    ).toHaveClass('visually-hidden');
    const art = receipt.querySelector('[aria-hidden="true"]');
    expect(art).not.toBeNull();
    const pres = art!.querySelectorAll('pre');
    expect(pres).toHaveLength(2);
    expect(nth(pres, 0)).toHaveTextContent('ALICE WALLET');
    expect(nth(pres, 0).textContent).toMatch(/10\.50 │\s*$/m);
    expect(nth(pres, 1)).toHaveTextContent('BOB WALLET');
    expect(nth(pres, 1).textContent).toMatch(/│ 10\.50/);
    expect(within(receipt).getByText('DEBITS = CREDITS ● BALANCED')).toBeInTheDocument();
    await expectNoA11yViolations(receipt);
  });

  it('falls back to short ids and shows JPY without decimals', async () => {
    const receipt = await printReceipt(transfer({ ledger: 392, amount: '1500000' }));
    expect(
      within(receipt).getByText(
        'Debit account 11111111 1,500,000 JPY; credit account 22222222 1,500,000 JPY.',
      ),
    ).toBeInTheDocument();
    const pres = receipt.querySelectorAll('[aria-hidden="true"] pre');
    expect(nth(pres, 0)).toHaveTextContent('ACCT 11111111');
    expect(nth(pres, 0).textContent).toContain('1,500,000');
    expect(nth(pres, 0).textContent).not.toMatch(/1,500,000\./);
    await expectNoA11yViolations(receipt);
  });
});

describe('tAccountLines', () => {
  it('lines up the columns on the bar', () => {
    const lines = tAccountLines(['CASH'], '12.50', '').split('\n');
    const bar = nth(lines, 1).indexOf('┬');
    expect(nth(lines, 2).indexOf('│')).toBe(bar);
    expect(nth(lines, 3).indexOf('│')).toBe(bar);
    expect(nth(lines, 3).trimEnd()).toBe('12.50 │');
  });
});
