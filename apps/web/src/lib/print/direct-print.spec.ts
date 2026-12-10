import { printDirect, printPaths } from '@/lib/print/direct-print';

describe('direct printing', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
    document.querySelectorAll('iframe').forEach((f) => f.remove());
  });

  it('the paths of the three documents', () => {
    expect(printPaths.fileLabel('p 1')).toBe('/app/patients/p%201/card');
    expect(printPaths.visitToken('v1')).toBe('/app/opd/visits/v1/token');
    expect(printPaths.feeReceipt('v1')).toBe('/app/opd/visits/v1/receipt');
  });

  it('loads the page in a hidden frame, prints from it and removes the frame later', async () => {
    const done = printDirect('/app/patients/p1/card');
    const frame = document.querySelector('iframe.print-frame') as HTMLIFrameElement;
    expect(frame.getAttribute('aria-hidden')).toBe('true');
    expect(frame.getAttribute('src')).toBe('/app/patients/p1/card');
    const printSpy = jest.fn();
    Object.defineProperty(frame, 'contentWindow', {
      value: { focus: jest.fn(), print: printSpy },
    });
    frame.dispatchEvent(new Event('load'));
    jest.advanceTimersByTime(1000);
    await done;
    expect(printSpy).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(200_000);
    expect(document.querySelector('iframe.print-frame')).toBeNull();
  });
});
