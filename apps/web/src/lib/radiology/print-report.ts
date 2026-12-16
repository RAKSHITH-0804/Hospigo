import { directPrintConfig } from '@/config/print';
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
