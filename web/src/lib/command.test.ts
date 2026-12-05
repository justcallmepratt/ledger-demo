import { account } from '@/test/fixtures';
import { accountHref, looksLikeId, parseCommand, resolveAccount, transferHref } from './command';

describe('parseCommand', () => {
  it.each([
    ['DASH', '/'],
    ['100', '/'],
    ['xfer', '/transfers/new'],
    ['200', '/transfers/new'],
    ['  pend  ', '/transfers/pending'],
    ['300', '/transfers/pending'],
    ['Act', '/activity'],
    ['400', '/activity'],
  ])('%s goes to %s', (input, href) => {
    expect(parseCommand(input)).toEqual({ kind: 'go', href });
  });

  it('reads XFER with one or two accounts', () => {
    expect(parseCommand('xfer alice bob')).toEqual({ kind: 'xfer', from: 'alice', to: 'bob' });
    expect(parseCommand('200 alice')).toEqual({ kind: 'xfer', from: 'alice', to: null });
    expect(parseCommand('XFER a b c')).toMatchObject({ kind: 'usage' });
  });

  it('keeps the whole rest of the line for ACCT', () => {
    expect(parseCommand('acct  Alice wallet ')).toEqual({ kind: 'acct', query: 'Alice wallet' });
    expect(parseCommand('ACCT')).toMatchObject({ kind: 'usage' });
  });

  it('knows HELP, empty and unknown input', () => {
    expect(parseCommand('help')).toEqual({ kind: 'help' });
    expect(parseCommand('   ')).toEqual({ kind: 'empty' });
    expect(parseCommand('foo bar')).toEqual({ kind: 'unknown', word: 'foo' });
  });

  it('rejects arguments on page commands', () => {
    expect(parseCommand('DASH now')).toEqual({
      kind: 'usage',
      message: 'DASH takes no arguments.',
    });
  });
});

describe('hrefs', () => {
  it('builds transfer and account links', () => {
    expect(transferHref()).toBe('/transfers/new');
    expect(transferHref('a', 'b')).toBe('/transfers/new?from=a&to=b');
    expect(transferHref('a', null)).toBe('/transfers/new?from=a');
    expect(accountHref('x/y')).toBe('/accounts/x%2Fy');
  });

  it('spots a full account id', () => {
    expect(looksLikeId('11111111-1111-4111-8111-111111111111')).toBe(true);
    expect(looksLikeId('alice')).toBe(false);
  });
});

describe('resolveAccount', () => {
  const alice = account({ id: '11111111-1111-4111-8111-111111111111', name: 'Alice wallet' });
  const alpha = account({ id: '22222222-2222-4222-8222-222222222222', name: 'Alpha fund' });
  const bob = account({ id: '33333333-3333-4333-8333-333333333333', name: 'Bob' });
  const all = [alice, alpha, bob];

  it('matches an exact id or a unique name prefix', () => {
    expect(resolveAccount(alpha.id.toUpperCase(), all)).toEqual({ kind: 'one', account: alpha });
    expect(resolveAccount('ali', all)).toEqual({ kind: 'one', account: alice });
    expect(resolveAccount('BOB', all)).toEqual({ kind: 'one', account: bob });
    expect(resolveAccount('3333', all)).toEqual({ kind: 'one', account: bob });
  });

  it('offers a choice when several match, and nothing when none do', () => {
    expect(resolveAccount('al', all)).toEqual({ kind: 'many', accounts: [alice, alpha] });
    expect(resolveAccount('zed', all)).toEqual({ kind: 'none' });
    expect(resolveAccount(' ', all)).toEqual({ kind: 'none' });
  });

  it('prefers an exact name over a longer one with the same prefix', () => {
    const bobby = account({ id: '44444444-4444-4444-8444-444444444444', name: 'Bobby' });
    expect(resolveAccount('bob', [bob, bobby])).toEqual({ kind: 'one', account: bob });
  });
});
