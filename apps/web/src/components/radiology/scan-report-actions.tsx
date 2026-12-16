'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { staffCopy } from '@/config/staff-copy';
import { fill } from '@/lib/opd/clinical-format';
import { printReportCopy } from '@/lib/radiology/print-report';
import { downloadReportFile, openReportFile } from '@/lib/radiology/report-actions';
import { reportOpensInBrowser } from '@/lib/radiology/types';

const copy = staffCopy.radiology.visitScans;

/**
 * Open (or download) and Print copy of one report, for a list that only shows the report (the patient page's Reports tab). A
 * PDF or typed report opens in the browser, a Word file downloads; the file route adds the token on the server, so no token
 * is in any address. The API decides who may open it and logs every opening.
 */
export function ScanReportActions({
  report,
  scan,
}: {
  report: { id: string; format: string };
  scan: string;
}) {
  const [note, setNote] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const inBrowser = reportOpensInBrowser(report.format);

  async function print() {
    setNote(null);
    const outcome = await printReportCopy(report);
    if (outcome === 'word') setNote({ tone: 'info', text: copy.printWord });
    if (outcome === 'failed') setNote({ tone: 'error', text: copy.printFailed });
  }

  return (
    <div className="flex flex-col items-start gap-[var(--space-1)]">
      <div className="flex flex-wrap items-center gap-[var(--space-2)]">
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={fill(inBrowser ? copy.openLabel : copy.downloadLabel, { scan })}
          onClick={() => (inBrowser ? openReportFile(report.id) : downloadReportFile(report.id))}
        >
          {inBrowser ? copy.open : copy.download}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={fill(copy.printLabel, { scan })}
          onClick={() => void print()}
        >
          {copy.print}
        </Button>
      </div>
      {note ? (
        <p
          role={note.tone === 'error' ? 'alert' : 'status'}
          className={
            note.tone === 'error'
              ? 'type-small text-destructive'
              : 'type-small text-muted-foreground'
          }
        >
          {note.text}
        </p>
      ) : null}
    </div>
  );
}
