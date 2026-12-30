import type { ReactNode } from 'react';
import { Inter } from 'next/font/google';
import { AuthGuard } from '@/lib/auth-guard';
import { themeInitScript } from '@/lib/theme/theme';
import { cn } from '@/lib/utils';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  // the font stack itself is the --font-sans token (tokens.css); Inter is its fallback
  variable: '--font-inter',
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
    // the theme script sets data-theme on <html> before React starts, hence the suppressed warning
    <html lang="en" className={cn('font-sans', inter.variable)} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript() }} />
      </head>
      <body>
        <AuthGuard>{children}</AuthGuard>
      </body>
    </html>
  );
}
