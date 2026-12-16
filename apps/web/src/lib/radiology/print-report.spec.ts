import { printDirect } from '@/lib/print/direct-print';
import { printReportCopy } from './print-report';

jest.mock('@/lib/print/direct-print', () => ({
  ...jest.requireActual('@/lib/print/direct-print'),
  printDirect: jest.fn(),
}));

const direct = jest.mocked(printDirect);

describe('printing the patient copy of a report', () => {
  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('a typed report prints on the letterhead page, through the hidden frame', async () => {
    direct.mockResolvedValue({ ok: true });
    expect(await printReportCopy({ id: 'r1', format: 'TYPED' })).toBe('printed');
    expect(direct).toHaveBeenCalledWith('/print/radiology/reports/r1');
  });

  it('says so when the typed copy could not be printed', async () => {
    direct.mockResolvedValue({ ok: false });
    expect(await printReportCopy({ id: 'r1', format: 'TYPED' })).toBe('failed');
  });

  it('a Word report is downloaded instead (it cannot be printed from here)', async () => {
    const open = jest.spyOn(window, 'open').mockReturnValue(null);
    expect(await printReportCopy({ id: 'r2', format: 'DOCX' })).toBe('word');
    expect(open).toHaveBeenCalledWith(
      '/api/staff/radiology/reports/r2/file',
      '_blank',
      'noopener,noreferrer',
    );
    expect(direct).not.toHaveBeenCalled();
    open.mockRestore();
  });
});
