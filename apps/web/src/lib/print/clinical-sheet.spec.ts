import { readFileSync } from 'fs';
import { join } from 'path';
import { makeConsult, makeNote } from '@/lib/opd/clinical-test-fixtures';
import type { ConsultationResponse } from '@/lib/opd/clinical-types';
import type { InkDoc } from '@/lib/opd/ink';
import {
  buildPatientReport,
  buildPrescription,
  flowPageRule,
  receptionLine,
} from './clinical-sheet';

const base = { hospitalName: 'Hospital', logoId: null, values: [], template: null, amended: false };
const penDoc: InkDoc = {
  v: 1,
  width: 1000,
  height: 600,
  strokes: [
    {
      pts: [
        [1, 2, 0.5, 0],
        [30, 40, 0.5, 5],
      ],
    },
  ],
};

function consult(over: Partial<ConsultationResponse> = {}): ConsultationResponse {
  return makeConsult({
    consultation: makeNote({ status: 'COMPLETED', complaints: 'Cough', diagnosis: 'Cold' }),
    ...over,
  });
}
const keys = (c: ConsultationResponse) =>
  buildPatientReport({ ...base, consultation: c, vitals: null, tests: null }).sections.map(
    (s) => s.key,
  );

describe('patient report data', () => {
  it('leaves out every empty section, with no gap', () => {
    expect(keys(consult())).toEqual(['symptoms', 'diagnosis']);
    const full = consult({
      consultation: makeNote({
        status: 'COMPLETED',
        complaints: 'a',
        diagnosis: 'b',
        advice: 'c',
        followUpDate: '2026-12-24',
      }),
      prescription: [
        {
          lineNo: 1,
          medicineId: null,
          medicineName: 'Dolo',
          isUnlisted: false,
          dose: '1',
          frequency: '3',
          duration: '10',
          instructions: null,
        },
      ],
    });
    expect(keys(full)).toEqual(['symptoms', 'diagnosis', 'medicines', 'advice', 'followUp']);
  });

  it("Symptoms is the doctor's text; the reception line only shows when the doctor wrote nothing", () => {
    const visit = { ...makeConsult().visit, receptionSymptoms: 'Fever', receptionistName: 'Asha' };
    const wrote = consult({ visit });
    const none = consult({
      visit,
      consultation: makeNote({ status: 'COMPLETED', diagnosis: 'x' }),
    });
    const s1 = buildPatientReport({ ...base, consultation: wrote, vitals: null, tests: null })
      .sections[0]!;
    const s2 = buildPatientReport({ ...base, consultation: none, vitals: null, tests: null })
      .sections[0]!;
    expect(s1.content).toEqual({ kind: 'text', text: 'Cough' });
    expect(s2.content).toEqual({ kind: 'text', text: 'Asha: Fever' });
    expect(receptionLine(none)).toBe('Asha: Fever');
  });

  it('a pen block prints its strokes, a typed block its text', () => {
    const c = consult({
      ink: {
        diagnosis: {
          source: 'PEN',
          strokes: penDoc,
          convertedText: 'Cold',
          status: 'DONE',
          updatedAt: '',
        },
      },
    });
    const sections = buildPatientReport({
      ...base,
      consultation: c,
      vitals: null,
      tests: null,
    }).sections;
    expect(sections.find((s) => s.key === 'diagnosis')!.content.kind).toBe('ink');
    expect(sections.find((s) => s.key === 'symptoms')!.content.kind).toBe('text');
  });

  it('medicines are rows with No, Medicine, Dose, Frequency and Days', () => {
    const c = consult({
      prescription: [
        {
          lineNo: 1,
          medicineId: null,
          medicineName: 'Dolo 650',
          isUnlisted: false,
          dose: '1',
          frequency: '2',
          duration: '10',
          instructions: 'After food',
        },
      ],
    });
    const med = buildPatientReport({
      ...base,
      consultation: c,
      vitals: null,
      tests: null,
    }).sections.find((s) => s.key === 'medicines')!;
    expect(med.content).toEqual({
      kind: 'medicines',
      rows: [{ no: 1, name: 'Dolo 650', dose: '1', frequency: '2 times a day', days: '10 days' }],
    });
    expect(buildPrescription({ ...base, consultation: c }).instructions).toBe('After food');
  });
});

describe('paper and wrapping', () => {
  it('is A5 with a 10 mm margin unless the template says otherwise', () => {
    expect(flowPageRule(buildPrescription({ ...base, consultation: consult() }).paper)).toBe(
      '@page { size: 148mm 210mm; margin: 10mm; }',
    );
  });

  it('the css makes long text wrap inside its block (a long unbroken word breaks)', () => {
    const css = readFileSync(join(__dirname, '../../app/globals.css'), 'utf8');
    for (const selector of ['.note-text', '.csheet-text', '.csheet']) {
      const at = css.indexOf(`${selector} {`);
      expect(at).toBeGreaterThan(-1);
      expect(css.slice(at, css.indexOf('}', at))).toContain('overflow-wrap: anywhere');
    }
    expect(css).toContain('break-inside: avoid');
  });
});
