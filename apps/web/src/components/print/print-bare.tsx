import type { ReactNode } from 'react';

/** Direct printing: a message in place of the document (not found, switched off, no permission). No page chrome. */
export function PrintBareMessage({ children }: { children: ReactNode }) {
  return (
    <p className="print-bare-message" data-print-error="true" role="alert">
      {children}
    </p>
  );
}
