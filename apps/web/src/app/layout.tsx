import type { ReactNode } from 'react';
import { Inter } from 'next/font/google';
import { AuthGuard } from '@/lib/auth-guard';
import { cn } from '@/lib/utils';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-sans',
  display: 'swap',
});

export const metadata = {
  title: {
    default: 'Hospigo',
    template: '%s | Hospigo',
  },
  description: 'Hospital operations',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={cn('font-sans', inter.variable)}>
      <body>
        <AuthGuard>{children}</AuthGuard>
      </body>
    </html>
  );
}
