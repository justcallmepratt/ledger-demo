import Link from 'next/link';

export const metadata = { title: 'Not found' };

export default function NotFound() {
  return (
    <div className="pane">
      <div className="pane__head">
        <h1>404: Screen not found</h1>
      </div>
      <div className="pane__body">
        <p>There is no screen at this address.</p>
        <Link className="key" href="/">
          Back to the dashboard
        </Link>
      </div>
    </div>
  );
}
