import { directPrintConfig } from '@/config/print';
import { printDirect, printPaths } from '@/lib/print/direct-print';
import { radiologyReportFileHref } from './types';

/**
 * Prints the patient's copy of a report (a PDF) WITHOUT showing a page of the app: the file is loaded in a hidden frame
 * and the browser's print window opens for it. A Word file cannot be printed this way: it is downloaded instead (the
 * caller checks the format). Resolves { ok: false } when the file could not be loaded (no permission, not found, slow
 * network), so the screen can show a small message. Opening the file is logged by the API like any other opening.
 */
export function printReportFile(reportId: string): Promise<{ ok: boolean }> {
  return new Promise((resolve) => {
    const frame = document.createElement('iframe');
    frame.className = 'print-frame';
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.src = radiologyReportFileHref(reportId);
    let settled = false;
    const finish = (ok: boolean, removeAfterMs: number) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(loadTimer);
      setTimeout(() => frame.remove(), removeAfterMs);
      resolve({ ok });
    };
    const loadTimer = setTimeout(() => finish(false, 0), directPrintConfig.loadTimeoutMs);
    frame.addEventListener('load', () => {
      setTimeout(() => {
        try {
          const win = frame.contentWindow;
          if (!win) {
            finish(false, 0);
            return;
          }
          win.focus();
          win.print();
          finish(true, directPrintConfig.removeAfterMs);
        } catch {
          finish(false, 0);
        }
      }, directPrintConfig.settleMs);
    });
    document.body.appendChild(frame);
  });
}

export type ReportPrintOutcome = 'printed' | 'word' | 'failed';

/**
 * Prints the patient's copy of a report, whatever its kind, without showing a page of the app. A typed report prints on the
 * hospital letterhead (A4); an uploaded PDF prints as the file it is; a Word file cannot be printed from here, so it is
 * downloaded and the caller says so ('word'). Opening is logged by the API in every case.
 */
export async function printReportCopy(report: {
  id: string;
  format: string;
}): Promise<ReportPrintOutcome> {
  if (report.format === 'TYPED') {
    return (await printDirect(printPaths.radiologyReport(report.id))).ok ? 'printed' : 'failed';
  }
  if (report.format === 'PDF') {
    return (await printReportFile(report.id)).ok ? 'printed' : 'failed';
  }
  window.open(radiologyReportFileHref(report.id), '_blank', 'noopener,noreferrer');
  return 'word';
}
