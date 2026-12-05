import type { ApiProblem } from '@/lib/api/problem';
import { describeProblem } from '@/lib/api/result-codes';

/** A failed call as one sentence plus the raw code, e.g. "✕ Not enough credits. exceeds_credits". */
export function ProblemText({ problem, retry }: { problem: ApiProblem; retry?: () => void }) {
  const { message, code } = describeProblem(problem);
  return (
    <div className="problem" role="alert">
      <span aria-hidden="true">✕ </span>
      {message} <code>{code}</code>
      {retry ? (
        <>
          {' '}
          <button type="button" className="key key--small" onClick={retry}>
            Retry
          </button>
        </>
      ) : null}
    </div>
  );
}
