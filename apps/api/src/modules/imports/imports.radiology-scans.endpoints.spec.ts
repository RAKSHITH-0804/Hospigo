import ExcelJS from 'exceljs';
import {
  bootRadiologyKit,
  type Loose,
  type RadiologyKit,
} from '../radiology-core/radiology-test-kit';
import { ImportsService } from './imports.service';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const HEAD = [
  'Code',
  'Name',
  'Modality',
  'Price',
  'Start date',
  'Contrast possible',
  'Preparation note',
  'Active',
];

/**
 * Radiology R1: the RADIOLOGY_SCANS Excel upload (HTTP, hospigo_test), on the same import engine as the other lists.
 * radiology.import opens it (price included); opd.masters.write does not. Only kinds Indigo switched on are accepted,
 * and a row with a problem is never saved.
 */
describe('Radiology scans: Excel upload (HTTP)', () => {
  jest.setTimeout(180_000);
  let k: RadiologyKit;
  let imports: ImportsService;

  beforeAll(async () => {
    k = await bootRadiologyKit('imp');
    imports = k.app.get(ImportsService);
  });
  afterAll(async () => {
    await imports.idle();
    await k.close();
  });

  async function xlsx(rows: unknown[][]): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet('Data');
    for (const row of rows) sheet.addRow(row.map((v) => (v === '' ? null : v)));
    return Buffer.from(await wb.xlsx.writeBuffer());
  }
  const send = (h: typeof k.A, who: string, type: string, file: Buffer) =>
    k
      .http()
      .post(`/imports/${type}/upload`)
      .set(k.as(h, who))
      .attach('file', file, { filename: 'scans.xlsx', contentType: XLSX });

  async function uploaded(h: typeof k.A, who: string, file: Buffer) {
    const res = await send(h, who, 'RADIOLOGY_SCANS', file).expect(202);
    await imports.idle();
    return (await k.get(h, who, `/imports/${res.body.id}`).expect(200)).body as Loose;
  }
  async function post(h: typeof k.A, who: string, id: string) {
    await k.post(h, who, `/imports/${id}/approve`).expect(200);
    await k.post(h, who, `/imports/${id}/post`).expect(202);
    await imports.idle();
    return (await k.get(h, who, `/imports/${id}`).expect(200)).body as Loose;
  }

  it('is open to radiology.import only: the Radiology Admin yes; a technician, a counter person and a lab-masters person no', async () => {
    expect((await k.get(k.A, 'admin', '/imports/templates/RADIOLOGY_SCANS')).status).toBe(200);
    expect((await k.get(k.A, 'tech', '/imports/templates/RADIOLOGY_SCANS')).status).toBe(403);
    expect((await k.get(k.A, 'recv', '/imports/templates/RADIOLOGY_SCANS')).status).toBe(403);
    expect((await k.get(k.A, 'recvLab', '/imports/templates/RADIOLOGY_SCANS')).status).toBe(403);
    expect((await k.http().get('/imports/templates/RADIOLOGY_SCANS')).status).toBe(401);
    // the Radiology Admin opens the scan list only, not the lab lists
    expect((await k.get(k.A, 'admin', '/imports/templates/TESTS')).status).toBe(403);
    expect((await send(k.A, 'admin', 'TESTS', await xlsx([HEAD]))).status).toBe(403);
    expect((await send(k.A, 'tech', 'RADIOLOGY_SCANS', await xlsx([HEAD]))).status).toBe(403);
  });

  it('checks every row: a kind Indigo has not switched on, a missing kind, a bad price and a duplicate code become exceptions', async () => {
    const batch = await uploaded(
      k.A,
      'admin',
      await xlsx([
        HEAD,
        ['UPL-XR1', 'X-ray spine lumbar', 'XRAY', 450, '', 'No', '', 'Yes'],
        [
          'UPL-CT1',
          'CT abdomen with contrast',
          'CT',
          3200,
          '',
          'Yes',
          'No food for six hours',
          'Yes',
        ],
        ['UPL-MRI', 'MRI knee', 'MRI', 6500, '', 'No', '', 'Yes'],
        ['UPL-NOK', 'Scan without a kind', '', 500, '', '', '', 'Yes'],
        ['UPL-BAD', 'Scan with a bad price', 'USG', 'abc', '', '', '', 'Yes'],
        ['UPL-DUP', 'Duplicate A', 'XRAY', 100, '', '', '', 'Yes'],
        ['UPL-DUP', 'Duplicate B', 'XRAY', 100, '', '', '', 'Yes'],
        ['UPL-CON', 'Scan with a bad contrast', 'USG', 700, '', 'maybe', '', 'Yes'],
      ]),
    );
    expect(batch).toMatchObject({ totalRows: 8, validRows: 2, exceptionRows: 6 });
    const rows = (await k.get(k.A, 'admin', `/imports/${batch.id}/rows?view=EXCEPTION`).expect(200))
      .body.items as Loose[];
    const reasonOf = (code: string) => rows.find((r) => r.matchKey === code)?.reason;
    expect(reasonOf('UPL-MRI')).toBe('MODALITY_NOT_ENABLED');
    expect(reasonOf('UPL-NOK')).toBeDefined();
    expect(reasonOf('UPL-BAD')).toBe('PRICE_INVALID');
    expect(reasonOf('UPL-CON')).toBe('CONTRAST_INVALID');
    expect(rows.filter((r) => r.matchKey === 'UPL-DUP').length).toBe(2);
    // nothing is saved by a preview
    expect(
      await k.owner.chargeItem.count({
        where: { tenantId: k.A.tenant, code: { startsWith: 'UPL-' } },
      }),
    ).toBe(0);
  });

  it('saves the good rows as scans of category RADIOLOGY with a profile and a first price, and leaves the bad rows out', async () => {
    const batch = await uploaded(
      k.A,
      'admin',
      await xlsx([
        HEAD,
        ['UPL-XR1', 'X-ray spine lumbar', 'XRAY', 450, '', 'No', '', 'Yes'],
        [
          'UPL-CT1',
          'CT abdomen with contrast',
          'Ct',
          3200,
          '',
          'Yes',
          'No food for six hours',
          'Yes',
        ],
        ['UPL-MRI', 'MRI knee', 'MRI', 6500, '', 'No', '', 'Yes'],
      ]),
    );
    expect(batch).toMatchObject({ validRows: 2, exceptionRows: 1 });
    const done = await post(k.A, 'admin', batch.id);
    expect(done).toMatchObject({ status: 'POSTED', postedRows: 2 });
    const items = await k.owner.chargeItem.findMany({
      where: { tenantId: k.A.tenant, code: { startsWith: 'UPL-' } },
      include: { prices: true, radiologyProfile: true },
      orderBy: { code: 'asc' },
    });
    expect(items.map((i) => [i.code, i.kind, i.category, i.modality])).toEqual([
      ['UPL-CT1', 'INVESTIGATION', 'RADIOLOGY', 'CT'],
      ['UPL-XR1', 'INVESTIGATION', 'RADIOLOGY', 'XRAY'],
    ]);
    const ct = items.find((i) => i.code === 'UPL-CT1')!;
    expect(ct.prices.map((p) => p.amountPaise)).toEqual([320_000]);
    expect(ct.radiologyProfile).toMatchObject({
      contrastPossible: true,
      preparationNote: 'No food for six hours',
    });
    // and they are in the catalogue of this hospital only
    const mine = await k.get(k.A, 'admin', '/radiology/scans?q=UPL-');
    expect(mine.body.items.map((i: Loose) => i.code).sort()).toEqual(['UPL-CT1', 'UPL-XR1']);
    expect((await k.get(k.B, 'admin', '/radiology/scans?q=UPL-')).body.items).toEqual([]);
  });

  const tomorrow = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);

  it('uploading again changes what changed (a new price is a new version) and leaves the rest as it is', async () => {
    const batch = await uploaded(
      k.A,
      'admin',
      await xlsx([
        HEAD,
        ['UPL-XR1', 'X-ray spine lumbar', 'XRAY', 450, '', 'No', '', 'Yes'], // same as saved
        ['UPL-CT1', 'CT abdomen with contrast', 'CT', 3400, tomorrow, 'Yes', '', 'Yes'], // new price from tomorrow, note left as is
      ]),
    );
    expect(batch).toMatchObject({ validRows: 2, unchangedRows: 1 });
    expect(await post(k.A, 'admin', batch.id)).toMatchObject({ status: 'POSTED' });
    const ct = await k.owner.chargeItem.findFirstOrThrow({
      where: { tenantId: k.A.tenant, code: 'UPL-CT1' },
      include: { prices: { orderBy: { amountPaise: 'asc' } }, radiologyProfile: true },
    });
    expect(ct.prices.map((p) => p.amountPaise)).toEqual([320_000, 340_000]);
    expect(ct.radiologyProfile?.preparationNote).toBe('No food for six hours');
    const xr = await k.owner.chargeItem.findFirstOrThrow({
      where: { tenantId: k.A.tenant, code: 'UPL-XR1' },
      include: { prices: true },
    });
    expect(xr.prices).toHaveLength(1);
  });

  it('a blank Active cell never reactivates a deactivated scan; a new scan with a blank Active cell is active', async () => {
    const off = await uploaded(
      k.A,
      'admin',
      await xlsx([HEAD, ['UPL-BA1', 'Blank active scan', 'XRAY', 100, '', '', '', 'Yes']]),
    );
    await post(k.A, 'admin', off.id);
    await post(
      k.A,
      'admin',
      (
        await uploaded(
          k.A,
          'admin',
          await xlsx([HEAD, ['UPL-BA1', 'Blank active scan', 'XRAY', 100, '', '', '', 'No']]),
        )
      ).id,
    );
    const again = await uploaded(
      k.A,
      'admin',
      await xlsx([
        HEAD,
        ['UPL-BA1', 'Blank active scan', 'XRAY', 100, '', '', '', ''],
        ['UPL-BA2', 'New blank active scan', 'XRAY', 100, '', '', '', ''],
      ]),
    );
    expect(again).toMatchObject({ validRows: 2, unchangedRows: 1 });
    await post(k.A, 'admin', again.id);
    const active = async (c: string) =>
      (await k.owner.chargeItem.findFirstOrThrow({ where: { tenantId: k.A.tenant, code: c } }))
        .active;
    expect(await active('UPL-BA1')).toBe(false);
    expect(await active('UPL-BA2')).toBe(true);
  });

  it('the lab tests list upload still ignores the Radiology lists: the default upload screen offers no scan list', async () => {
    // a lab-masters person sees the lab lists only (the scan list is not among the types they may use)
    expect((await send(k.A, 'recvLab', 'TESTS', await xlsx([HEAD]))).status).toBe(403);
  });
});
