import { directPrintConfig } from '@/config/print';

/**
 * The documents a person prints. Each is a bare page (no sidebar, top bar or links) that exists only to be loaded in the
 * hidden print frame; none is reachable from a menu or a link, and none opens in the app.
 */
export const printPaths = {
  admissionSlip: (admissionId: string) =>
    `/print/ipd/admissions/${encodeURIComponent(admissionId)}/slip`,
  depositReceipt: (receiptId: string) => `/print/ipd/receipts/${encodeURIComponent(receiptId)}`,
  /** Every deposit and refund of one admission, with the totals. */
  moneyStatement: (admissionId: string) =>
    `/print/ipd/admissions/${encodeURIComponent(admissionId)}/money`,
  fileLabel: (patientId: string) => `/print/patients/${encodeURIComponent(patientId)}/card`,
  feeReceipt: (visitId: string) => `/print/opd/visits/${encodeURIComponent(visitId)}/receipt`,
  testsReceipt: (visitId: string, billId: string) =>
    `/print/opd/visits/${encodeURIComponent(visitId)}/tests/${encodeURIComponent(billId)}/receipt`,
  /** The bill of lab tests, scans or both, printed from the Investigations page. */
  investigationReceipt: (billId: string) =>
    `/print/investigations/bills/${encodeURIComponent(billId)}/receipt`,
  /** A typed Radiology report on the hospital letterhead (A4). */
  radiologyReport: (reportId: string) => `/print/radiology/reports/${encodeURIComponent(reportId)}`,
  prescription: (visitId: string) =>
    `/print/opd/visits/${encodeURIComponent(visitId)}/prescription`,
  patientReport: (visitId: string) => `/print/opd/visits/${encodeURIComponent(visitId)}/report`,
} as const;

export type DirectPrintResult = { ok: boolean };

/**
 * Prints a page of the app WITHOUT showing it: it is loaded in a hidden frame and the browser's print window opens
 * for it. There is no preview page in the app. (A browser always shows its own print window, unless it runs in
 * kiosk-printing mode; see the manual test file.) Resolves once the print window has been asked for, or with
 * { ok: false } when the page could not be loaded (no permission, not found, switched off, a slow network), so the
 * caller can show a small message on the same page.
 */
export function printDirect(path: string): Promise<DirectPrintResult> {
  return new Promise((resolve) => {
    const frame = document.createElement('iframe');
    frame.className = 'print-frame';
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.src = path;
    const remove = () => frame.remove();
    let settled = false;
    const finish = (result: DirectPrintResult, removeAfterMs: number) => {
      if (settled) {
        return;
      }
      settled = true;
      window.clearTimeout(giveUp);
      window.setTimeout(remove, removeAfterMs);
      resolve(result);
    };
    const giveUp = window.setTimeout(
      () => finish({ ok: false }, 0),
      directPrintConfig.loadTimeoutMs,
    );
    frame.addEventListener('load', () => {
      window.setTimeout(() => {
        let ready = false;
        try {
          ready = frame.contentDocument?.querySelector('[data-print-ready]') != null;
        } catch {
          ready = false;
        }
        if (!ready) {
          finish({ ok: false }, 0);
          return;
        }
        // the hidden frame takes the keyboard while it prints; it is given back, or Escape and Tab would be lost
        const before = document.activeElement;
        try {
          frame.contentWindow?.focus();
          frame.contentWindow?.print();
          if (before instanceof HTMLElement) before.focus({ preventScroll: true });
          finish({ ok: true }, directPrintConfig.removeAfterMs);
        } catch {
          finish({ ok: false }, 0);
        }
      }, directPrintConfig.settleMs);
    });
    document.body.appendChild(frame);
  });
}
