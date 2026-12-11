import { printDirect, printPaths } from '@/lib/print/direct-print';

describe('direct printing', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
    document.querySelectorAll('iframe').forEach((f) => f.remove());
  });

  function frameWith(ready: boolean, printSpy: jest.Mock) {
    const frame = document.querySelector('iframe.print-frame') as HTMLIFrameElement;
    Object.defineProperty(frame, 'contentWindow', { value: { focus: jest.fn(), print: printSpy } });
    Object.defineProperty(frame, 'contentDocument', {
      value: { querySelector: () => (ready ? {} : null) },
    });
    return frame;
  }

  it('every document prints from a bare /print page, none from an /app page', () => {
    expect(printPaths.fileLabel('p 1')).toBe('/print/patients/p%201/card');
    expect(printPaths.feeReceipt('v1')).toBe('/print/opd/visits/v1/receipt');
    expect(printPaths.testsReceipt('v1', 'b1')).toBe('/print/opd/visits/v1/tests/b1/receipt');
    expect(printPaths.prescription('v1')).toBe('/print/opd/visits/v1/prescription');
    expect(printPaths.patientReport('v1')).toBe('/print/opd/visits/v1/report');
    for (const path of Object.values(printPaths)) {
      expect(path('a', 'b')).not.toContain('/app/');
    }
  });

  it('loads the page in a hidden frame, prints from it and removes the frame later', async () => {
    const done = printDirect('/print/patients/p1/card');
    const frame = document.querySelector('iframe.print-frame') as HTMLIFrameElement;
    expect(frame.getAttribute('aria-hidden')).toBe('true');
    expect(frame.getAttribute('src')).toBe('/print/patients/p1/card');
    const printSpy = jest.fn();
    frameWith(true, printSpy);
    frame.dispatchEvent(new Event('load'));
    jest.advanceTimersByTime(1000);
    await expect(done).resolves.toEqual({ ok: true });
    expect(printSpy).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(200_000);
    expect(document.querySelector('iframe.print-frame')).toBeNull();
  });

  it('reports a failure (and prints nothing) when the page is not a printable document', async () => {
    const done = printDirect('/print/opd/visits/v1/report');
    const printSpy = jest.fn();
    const frame = frameWith(false, printSpy);
    frame.dispatchEvent(new Event('load'));
    jest.advanceTimersByTime(1000);
    await expect(done).resolves.toEqual({ ok: false });
    expect(printSpy).not.toHaveBeenCalled();
    jest.advanceTimersByTime(10);
    expect(document.querySelector('iframe.print-frame')).toBeNull();
  });

  it('reports a failure when the page never loads', async () => {
    const done = printDirect('/print/opd/visits/v1/report');
    jest.advanceTimersByTime(25_000);
    await expect(done).resolves.toEqual({ ok: false });
  });
});
