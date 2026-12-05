import type { Metadata, Viewport } from 'next';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/700.css';
import '@fontsource/vt323/400.css';
import './globals.css';
import { AppShell } from '@/components/AppShell';
import { Providers } from '@/components/Providers';

export const metadata: Metadata = {
  title: { default: 'Ledger/Core', template: '%s · Ledger/Core' },
  description: 'Double-entry ledger and payments demo dashboard. No real money.',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: '#110b02',
  colorScheme: 'dark',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>
          <AppShell>{children}</AppShell>
        </Providers>
      </body>
    </html>
  );
}
