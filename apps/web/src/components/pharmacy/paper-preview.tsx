import type { ReactNode } from 'react';
import { CardHeading } from '@/components/settings/page-title';
import { staffCopy } from '@/config/staff-copy';

/**
 * The paper of a pharmacy print page on screen: a titled panel with the sheet in the middle. On paper the
 * panel and its title are not there (the styles are for the screen only), so the print itself is unchanged.
 */
export function PaperPreview({ tools, children }: { tools?: ReactNode; children: ReactNode }) {
  return (
    <div className="pb-preview">
      <div className="pb-preview-head no-print">
        <CardHeading className="ui-panel-title">{staffCopy.pharmacy.billing.preview}</CardHeading>
        {tools}
      </div>
      {children}
    </div>
  );
}
