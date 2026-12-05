import type { Account } from './api/models';

/**
 * The header command line: parses what was typed into an action. Pure, no React.
 * Verbs are case-insensitive; account arguments are an id or a unique name prefix.
 */
export type Command =
  | { kind: 'empty' }
  | { kind: 'go'; href: string }
  | { kind: 'xfer'; from: string; to: string | null }
  | { kind: 'acct'; query: string }
  | { kind: 'help' }
  | { kind: 'usage'; message: string }
  | { kind: 'unknown'; word: string };

export interface CommandHelp {
  syntax: string;
  description: string;
}

export const COMMANDS: readonly CommandHelp[] = [
  { syntax: 'DASH or 100', description: 'Dashboard' },
  { syntax: 'XFER or 200', description: 'New transfer' },
  { syntax: 'XFER <from> <to>', description: 'New transfer between two accounts' },
  { syntax: 'PEND or 300', description: 'Pending transfers' },
  { syntax: 'ACT or 400', description: 'Activity' },
  { syntax: 'ACCT <name or id>', description: 'Open an account' },
  { syntax: 'HELP', description: 'Show this list' },
];

const PAGES: Record<string, string> = {
  DASH: '/',
  '100': '/',
  PEND: '/transfers/pending',
  '300': '/transfers/pending',
  ACT: '/activity',
  '400': '/activity',
};

export function parseCommand(input: string): Command {
  const line = input.trim();
  if (line === '') return { kind: 'empty' };
  const [head = '', ...args] = line.split(/\s+/);
  const verb = head.toUpperCase();
  const rest = line.slice(head.length).trim();

  const page = PAGES[verb];
  if (page !== undefined) {
    return args.length === 0
      ? { kind: 'go', href: page }
      : { kind: 'usage', message: `${verb} takes no arguments.` };
  }
  switch (verb) {
    case 'HELP':
    case '?':
      return { kind: 'help' };
    case 'XFER':
    case '200': {
      if (args.length === 0) return { kind: 'go', href: '/transfers/new' };
      const [from, to = null, ...extra] = args;
      if (from === undefined || extra.length > 0) {
        return { kind: 'usage', message: 'Usage: XFER <from> <to>.' };
      }
      return { kind: 'xfer', from, to };
    }
    case 'ACCT':
      return rest === ''
        ? { kind: 'usage', message: 'Usage: ACCT <name or id>.' }
        : { kind: 'acct', query: rest };
    default:
      return { kind: 'unknown', word: head };
  }
}

export function transferHref(from?: string | null, to?: string | null): string {
  const q = new URLSearchParams();
  if (from) q.set('from', from);
  if (to) q.set('to', to);
  const s = q.toString();
  return s ? `/transfers/new?${s}` : '/transfers/new';
}

export function accountHref(id: string): string {
  return `/accounts/${encodeURIComponent(id)}`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A full account id can be used without looking anything up. */
export function looksLikeId(s: string): boolean {
  return UUID.test(s);
}

export type Resolution =
  { kind: 'one'; account: Account } | { kind: 'many'; accounts: Account[] } | { kind: 'none' };

/**
 * Finds the account a query means: an exact id, else an exact name, else the accounts whose
 * id or name starts with it (case-insensitive). One match is a hit; several are a choice.
 */
export function resolveAccount(query: string, accounts: readonly Account[]): Resolution {
  const q = query.trim().toLowerCase();
  if (q === '') return { kind: 'none' };
  const exact =
    accounts.find((a) => a.id.toLowerCase() === q) ??
    (() => {
      const named = accounts.filter((a) => a.name.toLowerCase() === q);
      return named.length === 1 ? named[0] : undefined;
    })();
  if (exact) return { kind: 'one', account: exact };
  const matches = accounts.filter(
    (a) => a.name.toLowerCase().startsWith(q) || a.id.toLowerCase().startsWith(q),
  );
  const [first] = matches;
  if (first === undefined) return { kind: 'none' };
  if (matches.length === 1) return { kind: 'one', account: first };
  return { kind: 'many', accounts: matches };
}
