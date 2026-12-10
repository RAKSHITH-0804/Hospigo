import { directPrintConfig } from '@/config/print';

/** The pages a person prints from a list or from the after-payment screen. */
export const printPaths = {
  fileLabel: (patientId: string) => `/app/patients/${encodeURIComponent(patientId)}/card`,
  visitToken: (visitId: string) => `/app/opd/visits/${encodeURIComponent(visitId)}/token`,
  feeReceipt: (visitId: string) => `/app/opd/visits/${encodeURIComponent(visitId)}/receipt`,
} as const;

/**
 * Prints a page of the app WITHOUT showing it: it is loaded in a hidden frame and the browser's print window opens
 * for it. There is no preview page in the app. (A browser always shows its own print window, unless it runs in
 * kiosk-printing mode; see the manual test file.) Resolves once the print window has been asked for.
 */
export function printDirect(path: string): Promise<void> {
  return new Promise((resolve) => {
    const frame = document.createElement('iframe');
    frame.className = 'print-frame';
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.src = path;
    const remove = () => frame.remove();
    frame.addEventListener('load', () => {
      window.setTimeout(() => {
        try {
          frame.contentWindow?.focus();
          frame.contentWindow?.print();
        } finally {
          window.setTimeout(remove, directPrintConfig.removeAfterMs);
          resolve();
        }
      }, directPrintConfig.settleMs);
    });
    document.body.appendChild(frame);
  });
}
