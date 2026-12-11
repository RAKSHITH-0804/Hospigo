import type { ReactNode } from 'react';

/**
 * Direct printing: these pages are loaded in a hidden frame and printed from there. They return a bare printable
 * document (no sidebar, top bar or links). Each page asks for the normal login and the same permission as before; the
 * pages are not in any menu, back route or link.
 */
export default function PrintLayout({ children }: { children: ReactNode }) {
  return <div className="print-root">{children}</div>;
}
