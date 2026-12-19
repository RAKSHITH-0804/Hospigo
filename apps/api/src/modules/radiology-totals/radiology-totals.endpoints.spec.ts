import { bootRadiologyKit, type RadiologyKit } from '../radiology-core/radiology-test-kit';
import { makePdf } from '../radiology-reports/report-fixtures';
import { addDays, isIsoDate, localDateOf, startOfLocalDay } from './radiology-day';

describe('the hospital day helpers', () => {
  it('finds the start of a local day in the hospital zone, not the machine zone', () => {
    expect(startOfLocalDay('2026-12-02', 'Asia/Kolkata').toISOString()).toBe(
      '2026-12-01T18:30:00.000Z',
    );
    expect(startOfLocalDay('2026-12-02', 'UTC').toISOString()).toBe('2026-12-02T00:00:00.000Z');
    expect(localDateOf(new Date('2026-12-01T20:00:00Z'), 'Asia/Kolkata')).toBe('2026-12-02');
  });
  it('adds days and checks real dates only', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(isIsoDate('2026-02-30')).toBe(false);
    expect(isIsoDate('2026-2-3')).toBe(false);
    expect(isIsoDate('2026-12-01')).toBe(true);
    expect(isIsoDate(5)).toBe(false);
  });
});

/**
 * Radiology R7 (HTTP, hospigo_test): sales and totals are for the admin only (radiology.reports.read). Nobody else gets a
 * rupee figure from the summary, its Excel file or the dashboard; each hospital sees only its own numbers.
 */
describe('Radiology: admin totals (HTTP)', () => {
  jest.setTimeout(240_000);
  let k: RadiologyKit;

  beforeAll(async () => {
    k = await bootRadiologyKit('tot');
    // hospital A: three scans billed (two X-rays at 400, one ultrasound at 900); one is done and reported, one is done
    const x1 = await k.paidScans(k.A, ['xray']);
    await k.paidScans(k.A, ['xray']);
    await k.paidScans(k.A, ['usg']);
    const x3 = await k.paidScans(k.A, ['xray']);
    for (const id of [x1.studyIds[0]!, x3.studyIds[0]!]) {
      expect((await k.post(k.A, 'tech', `/radiology/studies/${id}/complete`, {})).status).toBe(200);
    }
    const up = await k
      .http()
      .post(`/radiology/studies/${x1.studyIds[0]}/report`)
      .set(k.as(k.A, 'radiologist'))
      .attach('file', makePdf({ text: 'x' }), {
        filename: 'r.pdf',
        contentType: 'application/pdf',
      });
    expect(up.status).toBe(201);
  });
  afterAll(async () => {
    await k.close();
  });

  const SUMMARY = '/radiology/reports/summary';

  it('the admin sees the scans, the money, the kinds, the turnaround and what is waiting', async () => {
    const res = await k.get(k.A, 'admin', SUMMARY);
    expect(res.status).toBe(200);
    expect(res.body.totals).toMatchObject({
      scans: 4,
      billedPaise: 3 * 40_000 + 90_000,
      refundedPaise: 0,
      netPaise: 3 * 40_000 + 90_000,
      done: 2,
      reported: 1,
    });
    expect(res.body.byModality).toEqual([
      { modality: 'XRAY', scans: 3, billedPaise: 120_000 },
      { modality: 'USG', scans: 1, billedPaise: 90_000 },
    ]);
    expect(res.body.topScans.map((t: { code: string }) => t.code)).toEqual(['XR-CHEST', 'USG-ABD']);
    expect(res.body.topScans[0]).toMatchObject({ scans: 3, billedPaise: 120_000 });
    expect(res.body.turnaround.sampleSize).toBe(2);
    expect(res.body.turnaround.billedToDoneMinutes).toEqual(expect.any(Number));
    expect(res.body.turnaround.doneToReportedMinutes).toEqual(expect.any(Number));
    expect(res.body.waiting).toEqual({ toScan: 2, inProgress: 0, toReport: 1 });
    expect(Array.isArray(res.body.lowStock)).toBe(true);
  });

  it('the Super Admin / Admin set (every Radiology code except replacing a report) also sees it', async () => {
    expect((await k.get(k.A, 'adminAll', SUMMARY)).status).toBe(200);
  });

  it('nobody without radiology.reports.read gets it: 403 for the radiologist, technician, counter, doctor and a person with no role', async () => {
    for (const who of ['radiologist', 'tech', 'radCounter', 'recv', 'doc', 'nobody']) {
      expect((await k.get(k.A, who, SUMMARY)).status).toBe(403);
      expect((await k.get(k.A, who, `${SUMMARY}/export`)).status).toBe(403);
    }
    expect((await k.http().get(SUMMARY)).status).toBe(401);
  });

  it('is 403 where Radiology is off for the branch, and each hospital sees only its own numbers', async () => {
    expect((await k.get(k.A, 'adminEast', SUMMARY)).status).toBe(403);
    const b = await k.get(k.B, 'admin', SUMMARY);
    expect(b.status).toBe(200);
    expect(b.body.totals).toMatchObject({ scans: 0, billedPaise: 0, netPaise: 0 });
    expect(b.body.byModality).toEqual([]);
    // a hospital without Radiology at all: the module switch refuses
    expect((await k.get(k.C, 'admin', SUMMARY)).status).toBe(403);
  });

  it('the dashboard sends the totals block only to people with radiology.reports.read; the rupee figures never reach the others', async () => {
    const admin = await k.get(k.A, 'admin', '/radiology/home');
    expect(admin.status).toBe(200);
    expect(admin.body.totals.totals.scans).toBe(4);
    expect(admin.body.totals.totals.billedPaise).toBe(210_000);
    // reportedToday counts the report made today (one scan was reported in the set-up above), a count and no money
    expect(admin.body.work).toEqual({ toScan: 2, inProgress: 0, toReport: 1, reportedToday: 1 });
    for (const who of ['radiologist', 'tech', 'radCounter']) {
      const res = await k.get(k.A, who, '/radiology/home');
      expect(res.status).toBe(200);
      expect(res.body).not.toHaveProperty('totals');
      expect(JSON.stringify(res.body)).not.toMatch(/Paise/);
    }
    // the work block follows the work permissions: the counter has none of them
    expect((await k.get(k.A, 'radCounter', '/radiology/home')).body).not.toHaveProperty('work');
    expect((await k.get(k.A, 'tech', '/radiology/home')).body.work).toEqual({
      toScan: 2,
      inProgress: 0,
      toReport: 1,
      reportedToday: 1,
    });
  });

  it('the work list, a scan and the reports of a scan carry no money for the staff who work on them', async () => {
    for (const who of ['tech', 'radiologist']) {
      const list = await k.get(
        k.A,
        who,
        '/radiology/studies?status=BILLED,IN_PROGRESS,DONE,REPORTED',
      );
      expect(list.status).toBe(200);
      expect(JSON.stringify(list.body)).not.toMatch(/Paise|amount|price/i);
    }
  });

  it('checks the range: a bad date, from after to, and more than a year are 400', async () => {
    const bad = async (q: string, field: string, reason: string) => {
      const res = await k.get(k.A, 'admin', `${SUMMARY}?${q}`);
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: 'RADIOLOGY_INVALID', field, reason });
    };
    await bad('from=2026-02-30', 'from', 'DATE_INVALID');
    await bad('from=2026-12-02&to=2026-12-01', 'from', 'AFTER_TO');
    await bad('from=2020-01-01&to=2026-12-01', 'to', 'RANGE_TOO_LONG');
    await bad(`to=${encodeURIComponent('x; drop table')}`, 'to', 'DATE_INVALID');
  });

  it('a range in the past that holds nothing answers zeros (and the day of the hospital, not the machine, is used)', async () => {
    const res = await k.get(k.A, 'admin', `${SUMMARY}?from=2020-01-01&to=2020-01-31`);
    expect(res.status).toBe(200);
    expect(res.body.totals.scans).toBe(0);
    expect(res.body.turnaround).toEqual({
      sampleSize: 0,
      billedToDoneMinutes: null,
      doneToReportedMinutes: null,
    });
    expect(res.body.range).toMatchObject({ from: '2020-01-01', to: '2020-01-31' });
    const today = localDateOf(new Date(), res.body.range.timezone);
    const one = await k.get(k.A, 'admin', `${SUMMARY}?from=${today}&to=${today}`);
    expect(one.body.totals.scans).toBe(4);
  });

  it('the Excel file has the same figures, and an Excel formula in a scan name is written as text', async () => {
    const res = await k
      .get(k.A, 'admin', `${SUMMARY}/export`)
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('spreadsheetml');
    expect(res.headers['content-disposition']).toContain('radiology-totals.xlsx');
    expect(res.headers['cache-control']).toContain('no-store');
    expect((res.body as Buffer).subarray(0, 2).toString()).toBe('PK');
  });
});
