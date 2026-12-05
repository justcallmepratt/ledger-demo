import { Suspense } from 'react';
import { TransferForm } from '@/features/transfers/TransferForm';
import { Loading } from '@/components/Loading';

export const metadata = { title: 'New transfer' };

// The form reads ?from= / ?to= / ?pending= with useSearchParams, so it renders on the client.
export default function Page() {
  return (
    <Suspense fallback={<Loading what="transfer form" />}>
      <TransferForm />
    </Suspense>
  );
}
