'use client';

import { DEMO_MODE, resetDemo } from '@/lib/demo';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useFeed } from '@/lib/feed';
import { useNotices } from '@/lib/notices';
import { CommandLine } from './CommandLine';
import { ModeIndicator } from './ModeIndicator';
import { ReceiptDock } from './Receipt';
import { ReconLight } from './ReconLight';
import { Ticker } from './Ticker';

export const NAV = [
  { href: '/', label: 'Dashboard', key: 'F1' },
  { href: '/transfers/new', label: 'New transfer', key: 'F2' },
  { href: '/transfers/pending', label: 'Pending', key: 'F3' },
  { href: '/activity', label: 'Activity', key: 'F4' },
] as const;

const CRT_KEY = 'ledger.crt';

function isActive(pathname: string, href: string): boolean {
  return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * The terminal frame: menu, command line, mode indicator and recon light on top, the ticker
 * tape, the page, then the message line and the F-key status bar. The F-key legend is a list
 * of ordinary links; no function keys are captured, so browser shortcuts such as F5 keep working.
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? '/';
  const [crt, setCrt] = useState<'on' | 'off'>('on');

  useEffect(() => {
    const saved = window.localStorage.getItem(CRT_KEY);
    // Restoring a saved preference after hydration; nothing to sync with the server.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (saved === 'off') setCrt('off');
  }, []);

  const toggleCrt = () => {
    const next = crt === 'on' ? 'off' : 'on';
    setCrt(next);
    window.localStorage.setItem(CRT_KEY, next);
  };

  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <div className="crt" data-crt={crt}>
        <header className="topbar">
          <Link className="brand" href="/" aria-label="Ledger core, dashboard">
            <span className="brand__name">LEDGER/CORE</span>
            <span className="brand__sub">Double-entry terminal</span>
          </Link>
          <nav aria-label="Main">
            <ul className="menu">
              {NAV.map((n) => (
                <li key={n.href}>
                  <Link
                    href={n.href}
                    aria-current={isActive(pathname, n.href) ? 'page' : undefined}
                  >
                    {n.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <CommandLine />
          <div className="topbar__right">
            <ModeIndicator />
            <ReconLight />
          </div>
        </header>
        <Ticker />
        <main id="main" className="main" tabIndex={-1}>
          {children}
        </main>
        {/* Sticky, so it never moves when a page's content loads (no layout shift). */}
        <div className="dock">
          <MessageLine />
          <StatusBar crt={crt} onToggleCrt={toggleCrt} />
        </div>
      </div>
      <ReceiptDock />
    </>
  );
}

/** Notices in one fixed place, newest last. Errors are an alert and stay until dismissed. */
function MessageLine() {
  const { notices, dismiss } = useNotices();
  const errors = notices.filter((n) => n.kind === 'error');
  const others = notices.filter((n) => n.kind !== 'error');
  return (
    <div className="msgline">
      <div role="status" aria-live="polite">
        {others.map((n) => (
          <p key={n.id} className={`msgline__item msgline__item--${n.kind}`} style={{ margin: 0 }}>
            <span aria-hidden="true">{n.kind === 'success' ? '●' : '◆'}</span>
            <span>{n.message}</span>
            {n.code ? <code>{n.code}</code> : null}
            <button type="button" className="key key--small" onClick={() => dismiss(n.id)}>
              OK
            </button>
          </p>
        ))}
      </div>
      <div role="alert">
        {errors.map((n) => (
          <p key={n.id} className="msgline__item msgline__item--error" style={{ margin: 0 }}>
            <span aria-hidden="true">✕</span>
            <span>Error: {n.message}</span>
            {n.code ? <code>{n.code}</code> : null}
            <button type="button" className="key key--small" onClick={() => dismiss(n.id)}>
              Dismiss
            </button>
          </p>
        ))}
      </div>
      {notices.length === 0 ? (
        <p className="msgline__idle" style={{ margin: 0 }}>
          READY
        </p>
      ) : null}
    </div>
  );
}

function StatusBar({ crt, onToggleCrt }: { crt: 'on' | 'off'; onToggleCrt: () => void }) {
  const { status } = useFeed();
  const label = {
    connecting: 'Connecting',
    live: 'Live',
    reconnecting: 'Reconnecting',
    closed: 'Offline',
  }[status];
  return (
    <footer className="statusbar">
      <nav aria-label="Shortcuts">
        <ul className="statusbar__keys">
          {NAV.map((n) => (
            <li key={n.href}>
              <Link href={n.href}>
                <kbd aria-hidden="true">{n.key}</kbd>
                {n.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <div className="statusbar__right">
        <span className="conn" data-status={status}>
          Feed: {status === 'live' ? '● ' : status === 'connecting' ? '' : '✕ '}
          {label}
        </span>
        <button type="button" className="linkish" aria-pressed={crt === 'on'} onClick={onToggleCrt}>
          Screen effect {crt === 'on' ? 'on' : 'off'}
        </button>
        {DEMO_MODE ? (
          <>
            <span>Demo: Northwind Market and its people are fictional. No real money.</span>
            <button
              type="button"
              className="linkish"
              onClick={() => {
                resetDemo();
                window.location.reload();
              }}
            >
              Reset demo data
            </button>
          </>
        ) : (
          <span>No real money. Local demo.</span>
        )}
      </div>
    </footer>
  );
}
