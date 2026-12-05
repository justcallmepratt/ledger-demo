'use client';

import { FeedProvider } from '@/lib/feed';
import { LedgerProvider } from '@/lib/ledgers';
import { ModeProvider } from '@/lib/mode';
import { NoticeProvider } from '@/lib/notices';
import { ReceiptProvider } from '@/lib/receipt';
import { ReconProvider } from '@/lib/recon';

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <NoticeProvider>
      <LedgerProvider>
        <ReconProvider>
          <FeedProvider>
            <ReceiptProvider>
              <ModeProvider>{children}</ModeProvider>
            </ReceiptProvider>
          </FeedProvider>
        </ReconProvider>
      </LedgerProvider>
    </NoticeProvider>
  );
}
