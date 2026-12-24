import { radiologyReportFileHref } from './types';

/**
 * Opens a report file in a new tab (a PDF or a typed report shows in the browser). The address carries no token: the same-origin
 * session cookie is used, and the API logs the opening.
 */
export function openReportFile(reportId: string): void {
  window.open(radiologyReportFileHref(reportId), '_blank', 'noopener,noreferrer');
}

/** Saves a report file to the computer (a Word file always downloads; a PDF is saved instead of shown). */
export function downloadReportFile(reportId: string): void {
  const link = document.createElement('a');
  link.href = radiologyReportFileHref(reportId);
  link.download = '';
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
}
