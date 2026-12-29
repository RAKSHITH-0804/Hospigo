import type { ReactNode } from 'react';
import { staffCopy } from '@/config/staff-copy';

/**
 * The paper of a pharmacy print page on screen: a titled panel with the sheet in the middle. On paper the
 * panel and its title are not there (the styles are for the screen only), so the print itself is unchanged.
 */
export function PaperPreview({ tools, children }: { tools?: ReactNode; children: ReactNode }) {
  return (
    <div className="pb-preview">
      <div className="pb-preview-head no-print">
        <h2 className="ui-panel-title">{staffCopy.pharmacy.billing.preview}</h2>
        {tools}
      </div>
      {children}
    </div>
  );
}
