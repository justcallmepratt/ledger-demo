'use client';

import { useEffect, useId, useRef } from 'react';

/**
 * A modal <dialog> (showModal makes the rest of the page inert, so Tab stays inside).
 * Escape closes it through `onClose`; on unmount focus returns to the element that opened it,
 * or to `fallbackFocus` when that element is gone (e.g. its table row was removed).
 */
export function TerminalDialog({
  title,
  onClose,
  fallbackFocus,
  children,
}: {
  title: string;
  onClose: () => void;
  fallbackFocus?: React.RefObject<HTMLElement | null>;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
    const first = dialog.querySelector<HTMLElement>('input, select, textarea, button');
    first?.focus();
    const fallback = fallbackFocus?.current ?? null;
    return () => {
      if (typeof dialog.close === 'function' && dialog.open) dialog.close();
      if (opener && opener.isConnected) opener.focus();
      else fallback?.focus();
    };
  }, [fallbackFocus]);

  return (
    <dialog
      ref={ref}
      className="terminal-dialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose();
        }
      }}
    >
      <div className="pane__head">
        <h2 id={titleId}>{title}</h2>
      </div>
      <div className="pane__body">{children}</div>
    </dialog>
  );
}
