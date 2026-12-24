import type { ReactNode } from 'react';
import { PrintBackButton } from '@/components/print/print-back-button';

/** Direct printing: a message in place of the document (not found, switched off, no permission). No page chrome. */
export function PrintBareMessage({
  children,
  withBack = false,
}: {
  children: ReactNode;
  /** Adds a Back button (shown only when the page is open on its own, not in the print frame). */
  withBack?: boolean;
}) {
  return (
    <>
      <p className="print-bare-message" data-print-error="true" role="alert">
        {children}
      </p>
      {withBack ? <PrintBackButton /> : null}
    </>
  );
}
