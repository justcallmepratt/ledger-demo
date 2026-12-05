import { AccountDetail } from '@/features/accounts/AccountDetail';

export const metadata = { title: 'Account' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AccountDetail id={decodeURIComponent(id)} />;
}
