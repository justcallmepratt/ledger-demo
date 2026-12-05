'use client';

import { useRouter } from 'next/navigation';
import { useId, useRef, useState } from 'react';
import { api } from '@/lib/api/client';
import type { Account } from '@/lib/api/models';
import { ApiProblem } from '@/lib/api/problem';
import {
  COMMANDS,
  accountHref,
  looksLikeId,
  parseCommand,
  resolveAccount,
  transferHref,
} from '@/lib/command';
import { useNotices } from '@/lib/notices';
import s from './CommandLine.module.css';

/**
 * Financial-terminal command line (DASH, XFER a b, ACCT name, HELP, ...). A real form: Enter or
 * GO runs the command. Keys are handled on the input only; nothing is captured globally.
 * When an ACCT query matches several accounts they are offered in a listbox (combobox pattern).
 */
export function CommandLine() {
  const router = useRouter();
  const notices = useNotices();
  const ids = useId();
  const inputId = `${ids}-input`;
  const listId = `${ids}-list`;
  const hintId = `${ids}-hint`;
  const helpId = `${ids}-help`;

  const [text, setText] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [choices, setChoices] = useState<Account[]>([]);
  const [active, setActive] = useState(-1);
  const [help, setHelp] = useState(false);
  const accounts = useRef<Account[] | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const open = choices.length > 0;

  const reset = () => {
    setText('');
    setInvalid(false);
    setChoices([]);
    setActive(-1);
  };

  const go = (href: string) => {
    reset();
    setHelp(false);
    router.push(href);
  };

  const fail = (message: string) => {
    setInvalid(true);
    setChoices([]);
    notices.error(message);
  };

  const loadAccounts = async (): Promise<Account[] | null> => {
    if (accounts.current) return accounts.current;
    try {
      accounts.current = await api.allAccounts();
      return accounts.current;
    } catch (e) {
      fail(`Could not load accounts: ${ApiProblem.from(e).message}`);
      return null;
    }
  };

  /** An id is used as is; anything else must name exactly one account. */
  const resolveOne = async (query: string): Promise<string | null> => {
    if (looksLikeId(query)) return query;
    const list = await loadAccounts();
    if (!list) return null;
    const r = resolveAccount(query, list);
    if (r.kind === 'one') return r.account.id;
    fail(
      r.kind === 'none'
        ? `No account matches "${query}".`
        : `"${query}" matches ${r.accounts.length} accounts. Type more of the name.`,
    );
    return null;
  };

  const run = async () => {
    const cmd = parseCommand(text);
    switch (cmd.kind) {
      case 'empty':
        return;
      case 'go':
        return go(cmd.href);
      case 'help':
        reset();
        setHelp(true);
        notices.info('Command list shown under the command line.');
        return;
      case 'usage':
        return fail(cmd.message);
      case 'unknown':
        return fail(`Unknown command: ${cmd.word.toUpperCase()}. Type HELP.`);
      case 'xfer': {
        const from = await resolveOne(cmd.from);
        if (!from) return;
        const to = cmd.to === null ? null : await resolveOne(cmd.to);
        if (cmd.to !== null && !to) return;
        return go(transferHref(from, to));
      }
      case 'acct': {
        if (looksLikeId(cmd.query)) return go(accountHref(cmd.query));
        const list = await loadAccounts();
        if (!list) return;
        const r = resolveAccount(cmd.query, list);
        if (r.kind === 'one') return go(accountHref(r.account.id));
        if (r.kind === 'none') return fail(`No account matches "${cmd.query}".`);
        setChoices(r.accounts);
        setActive(0);
        notices.info(
          `${r.accounts.length} accounts match "${cmd.query}". Choose one from the list.`,
        );
        return;
      }
    }
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const chosen = open ? choices[active] : undefined;
    if (chosen) return go(accountHref(chosen.id));
    void run();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => (i + 1) % choices.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => (i <= 0 ? choices.length - 1 : i - 1));
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setChoices([]);
      setActive(-1);
    }
  };

  const cancel = () => {
    reset();
    setHelp(false);
    input.current?.focus();
  };

  return (
    <div className={s.wrap}>
      <form className={s.form} aria-label="Command line" onSubmit={onSubmit}>
        <label className={s.label} htmlFor={inputId}>
          Command
        </label>
        <input
          ref={input}
          id={inputId}
          className={s.input}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
          aria-describedby={hintId}
          aria-invalid={invalid || undefined}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setInvalid(false);
            if (open) {
              setChoices([]);
              setActive(-1);
            }
          }}
          onKeyDown={onKeyDown}
        />
        <span id={hintId} className="visually-hidden">
          For example XFER, PEND or ACCT and an account name. Type HELP for the list.
        </span>
        <button type="submit" className="key key--go">
          GO
        </button>
        <button type="button" className="key" onClick={cancel}>
          Cancel
        </button>
      </form>
      {open ? (
        <ul id={listId} role="listbox" aria-label="Matching accounts" className={s.list}>
          {choices.map((a, i) => (
            <li
              key={a.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={s.option}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => go(accountHref(a.id))}
            >
              <span>{a.name}</span> <code className={s.id}>{a.id}</code>
            </li>
          ))}
        </ul>
      ) : null}
      {help ? (
        <section id={helpId} className={s.help} aria-label="Commands">
          <dl className={s.helpList}>
            {COMMANDS.map((c) => (
              <div key={c.syntax} className={s.helpRow}>
                <dt>
                  <code>{c.syntax}</code>
                </dt>
                <dd>{c.description}</dd>
              </div>
            ))}
          </dl>
          <button type="button" className="key key--small" onClick={() => setHelp(false)}>
            Close help
          </button>
        </section>
      ) : null}
    </div>
  );
}
