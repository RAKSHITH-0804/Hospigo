import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen } from '@testing-library/react';
import { ConsultAmendPanel } from '@/components/opd/consult-amend-panel';
import { staffCopy } from '@/config/staff-copy';
import { ipdTermKeys } from '@/config/staff-copy/ipd';
import { setClientTerms } from '@/lib/terminology/terms-core';
import { runWithTerms } from '@/lib/terminology/terms-server';
import type { NoteView } from '@/lib/opd/clinical-types';

jest.mock('@/lib/opd/clinical-client', () => ({
  amendConsultation: jest.fn(),
  searchMedicines: jest.fn().mockResolvedValue({ ok: true, data: { items: [] } }),
}));

const note: NoteView = {
  id: 'n1',
  status: 'COMPLETED',
  complaints: 'cough',
  diagnosis: 'viral',
  advice: null,
  followUpDate: null,
  completedAt: '2026-11-26T10:00:00.000Z',
  createdAt: '2026-11-26T09:00:00.000Z',
  updatedAt: '2026-11-26T10:00:00.000Z',
};
const screenFor = () =>
  render(
    <ConsultAmendPanel
      visitId="v1"
      note={note}
      versions={[]}
      canAmend
      prescription={[]}
      search={{ minChars: 2, debounceMs: 0, limit: 5 }}
      onAmended={jest.fn()}
    />,
  );

describe('the hospital own words in the central copy accessor', () => {
  afterEach(() => setClientTerms({}));

  it('overriding "Symptoms" changes the consultation screen and a printed caption, keeping the capital style', () => {
    setClientTerms({ symptoms: 'Complaints list' });
    const { unmount } = screenFor();
    expect(screen.getByLabelText('Complaints list')).toBeTruthy();
    expect(screen.queryByLabelText('Symptoms')).toBeNull();
    unmount();
    expect(staffCopy.print.fields.receptionSymptoms).toBe('Complaints list told at reception');
    expect(staffCopy.opd.clinical.consult.needsText).toContain('complaints list');
  });

  it('keeps an abbreviation capital when the standard word is in the middle of a sentence', () => {
    setClientTerms({ admission: 'IP stay', bed: 'ICU cot' });
    expect(staffCopy.ipd.errors.conflicts.ADMISSION_CANCELLED).toContain('This IP stay was');
    expect(staffCopy.ipd.picker.freeBed).toBe('Free ICU cot');
  });

  it('another hospital (no words) is unaffected, and clearing the words brings the standard ones back', () => {
    setClientTerms({ symptoms: 'Complaints list' });
    expect(staffCopy.opd.clinical.consult.complaints).toBe('Complaints list');
    setClientTerms({});
    screenFor();
    expect(screen.getByLabelText('Symptoms')).toBeTruthy();
    expect(staffCopy.print.fields.receptionSymptoms).toBe('Symptoms told at reception');
  });

  it('on the server the words belong to one request only (a parallel request for another hospital is not touched)', async () => {
    const [a, b] = await Promise.all([
      Promise.resolve().then(() =>
        runWithTerms({ symptoms: 'Complaints list' }, async () => {
          await new Promise((r) => setTimeout(r, 5));
          return staffCopy.opd.clinical.consult.complaints;
        }),
      ),
      Promise.resolve().then(() =>
        runWithTerms({}, async () => {
          await new Promise((r) => setTimeout(r, 1));
          return staffCopy.opd.clinical.consult.complaints;
        }),
      ),
    ]);
    expect(a).toBe('Complaints list');
    expect(b).toBe('Symptoms');
  });

  it('the 59 terms are all in the list Indigo sets, 35 of them for the Inpatient module', () => {
    const keys = Object.keys(staffCopy.terms.keys);
    expect(keys).toHaveLength(59);
    expect(Object.keys(ipdTermKeys)).toHaveLength(35);
    for (const key of Object.keys(ipdTermKeys)) {
      expect(keys).toContain(key);
    }
    setClientTerms(Object.fromEntries(keys.map((k) => [k, `X${k}`])));
    expect(staffCopy.nav.patients).toBe('Xpatients');
    setClientTerms({});
  });

  it('no two terms start from the same word, and none is a banned word', () => {
    const words = Object.values(staffCopy.terms.keys as Record<string, string>).map((w) =>
      w.toLowerCase(),
    );
    expect(new Set(words).size).toBe(words.length);
    for (const word of Object.values(ipdTermKeys)) {
      expect(word).not.toMatch(/\b(demo|mock|test|seed|sample)\b/i);
    }
  });

  it('Indigo sends every term at each save, so the API accepts at least as many keys as there are', () => {
    const api = readFileSync(
      join(__dirname, '../../../../api/src/modules/indigo/indigo-setup.service.ts'),
      'utf8',
    );
    const keysMax = Number(/keysMax:\s*(\d+)/.exec(api)?.[1]);
    expect(keysMax).toBeGreaterThanOrEqual(Object.keys(staffCopy.terms.keys).length);
  });
});
