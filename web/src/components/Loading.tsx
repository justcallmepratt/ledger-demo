/** "LOADING ACCOUNTS▌": a terminal-style loading line, announced politely. */
export function Loading({ what }: { what: string }) {
  return (
    <p className="state" role="status">
      Loading {what}
      <span className="cursor" aria-hidden="true" />
    </p>
  );
}
