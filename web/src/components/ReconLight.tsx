'use client';

import { useRecon } from '@/lib/recon';

/** Header status light: RECON ● BAL / RECON ✕ 3 MISMATCH. Activating it re-checks now. */
export function ReconLight() {
  const { result, checking, error } = useRecon();
  let state: 'checking' | 'balanced' | 'mismatch' | 'error';
  let text: string;
  if (error && !result) {
    state = 'error';
    text = '✕ Recon offline';
  } else if (!result) {
    state = 'checking';
    text = 'Recon …';
  } else if (result.balanced) {
    state = 'balanced';
    text = 'Recon ● Balanced';
  } else {
    const n = result.accountMismatches.length;
    state = 'mismatch';
    text = `Recon ✕ ${n} mismatch${n === 1 ? '' : 'es'}`;
  }
  return <ReconButton state={state} text={text} checking={checking} />;
}

function ReconButton({
  state,
  text,
  checking,
}: {
  state: string;
  text: string;
  checking: boolean;
}) {
  const { check } = useRecon();
  return (
    <button
      type="button"
      className="recon"
      data-state={state}
      onClick={check}
      disabled={checking}
      aria-label={`${text}. Check the books again`}
    >
      {text}
    </button>
  );
}
