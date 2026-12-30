import { render } from '@testing-library/react';
import { ClinicalSheet } from '@/components/print/clinical-sheet';
import { penConfig } from '@/config/pen';
import { emptyDoc, type InkDoc } from '@/lib/opd/ink';
import type { ClinicalSheetData, SheetSection } from '@/lib/print/clinical-sheet';

const h = penConfig.lineHeightPx;

/** One short stroke on each of `lines` ruled lines. */
const written = (lines: number): InkDoc => ({
  ...emptyDoc(1000),
  strokes: Array.from({ length: lines }, (_, i) => ({
    pts: [
      [10, i * h + 10, 0.5, 0],
      [60, i * h + 14, 0.5, 5],
    ],
  })),
});

const ink = (key: string, lines: number): SheetSection => ({
  key,
  heading: key,
  content: { kind: 'ink', doc: written(lines) },
});

function sheet(sections: SheetSection[]) {
  const data: ClinicalSheetData = {
    hospitalName: 'Hospital',
    logoId: null,
    addressLine: '',
    contactLine: '',
    footerLine: '',
    doctor: { name: 'Dr Rao', qualifications: '', department: '', registrationNo: '' },
    patient: { name: 'Asha', age: '', gender: '', uhid: 'U1', date: '', token: '' },
    amended: false,
    sections,
    instructions: '',
    signatureImageId: null,
    signatureName: 'Dr Rao',
    paper: { widthMm: 148, heightMm: 210 },
  };
  return render(<ClinicalSheet data={data} variant="report" />).container;
}

/** The [top, bottom] of every printed piece of handwriting, in page order. */
const spans = (root: Element) =>
  Array.from(root.querySelectorAll('svg.csheet-ink')).map((svg) => {
    const [, top, , height] = svg.getAttribute('viewBox')!.split(' ').map(Number);
    return [top!, top! + height!];
  });

describe('printing long handwriting', () => {
  it.each([
    ['in the middle of the report', [ink('diagnosis', 60), ink('advice', 1)], 60],
    ['as the last section', [ink('advice', 60)], 60],
  ])('%s is printed in pieces that cover every line with no gap', (_name, sections, lines) => {
    const root = sheet(sections);
    const parts = spans(root).slice(0, sections.length > 1 ? -1 : undefined);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts[0]![0]).toBe(0);
    expect(parts[parts.length - 1]![1]).toBe(h * lines);
    for (let i = 1; i < parts.length; i += 1) {
      expect(parts[i]![0]).toBe(parts[i - 1]![1]);
    }
    for (const [top, bottom] of parts) {
      expect(bottom! - top!).toBeLessThanOrEqual(h * 10);
    }
  });

  it('keeps only the last piece with the signature, and the heading once', () => {
    const root = sheet([ink('advice', 60)]);
    const tail = root.querySelector('.csheet-tail')!;
    expect(tail.querySelectorAll('svg.csheet-ink')).toHaveLength(1);
    expect(tail.querySelector('.csheet-signature')).not.toBeNull();
    expect(root.querySelectorAll('.csheet-heading')).toHaveLength(1);
  });

  it('keeps a short block in one piece with the signature', () => {
    const root = sheet([ink('advice', 3)]);
    expect(spans(root)).toEqual([[0, h * 3]]);
    expect(root.querySelector('.csheet-tail .csheet-heading')).not.toBeNull();
  });
});
