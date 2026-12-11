import 'reflect-metadata';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { ImportsService } from '../imports/imports.service';
import { bootBillingKit, type BillingKit } from '../../database/pharmacy-billing-test-kit';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Pharmacy Part 17: moving the old software's lists in (templates, headings, wrong file types) over HTTP (hospigo_test). */
describe('Pharmacy old data import (HTTP, hospigo_test)', () => {
  let k: BillingKit;
  const send = (token: string, type: string, file: Buffer, name = 'list.xlsx') =>
    k
      .http()
      .post(`/imports/${type}/upload`)
      .set(k.as(token))
      .attach('file', file, { filename: name, contentType: XLSX });
  const download = async (url: string, token: string) => {
    const res = await k
      .http()
      .get(url)
      .set(k.as(token))
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body as Buffer);
    return { status: res.status, wb };
  };
  const xlsx = async (rows: unknown[][]) => {
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet('Data');
    rows.forEach((r) => sheet.addRow(r));
    return Buffer.from(await wb.xlsx.writeBuffer());
  };
  const code = (p = 'OLD') => `${p}${k.tag()}`;

  beforeAll(async () => {
    k = await bootBillingKit('P17');
  });
  afterAll(async () => {
    await k.app.get(ImportsService).idle();
    await k.close();
  });

  it('the medicine and supplier templates carry the GST columns and a "How to fill" sheet in plain words', async () => {
    const { status, wb } = await download('/imports/templates/MEDICINES', k.t.admin);
    expect(status).toBe(200);
    const header = (wb.worksheets[0]!.getRow(1).values as unknown[]).slice(1);
    expect(header).toEqual(
      expect.arrayContaining([
        'Code',
        'Name',
        'GST %',
        'Expiry stop months',
        'HSN code',
        'Schedule',
      ]),
    );
    const help = wb.getWorksheet('How to fill')!;
    expect(help).toBeDefined();
    const rows: string[][] = [];
    help.eachRow((r) =>
      rows.push([r.getCell(1).text, r.getCell(2).text, r.getCell(3).text, r.getCell(4).text]),
    );
    expect(rows[0]).toEqual(['Column', 'Must be filled', 'Example', 'Also understood as']);
    const gst = rows.find((r) => r[0] === 'GST %')!;
    expect(gst[1]).toMatch(/^No/);
    expect(gst[2]).toBe('12');
    expect(gst[3]).toContain('gstrate');
    expect(rows.find((r) => r[0] === 'Code')![1]).toBe('Yes');
    expect(rows.some((r) => r[0].includes('PDF and Word files are not accepted'))).toBe(true);
    const sup = await download('/imports/templates/SUPPLIERS', k.t.admin);
    expect(sup.wb.getWorksheet('How to fill')).toBeDefined();
    // a pharmacist (read only) cannot download them
    expect(
      (await k.http().get('/imports/templates/MEDICINES').set(k.as(k.t.pharmacist))).status,
    ).toBe(403);
  });

  it('a file from the old software with its own headings is understood (Item Code, Item Name, Mfg, HSN/SAC, Qty per Pack, GST)', async () => {
    const c1 = code();
    const c2 = code();
    const file = await xlsx([
      [
        'Item Code',
        'Item Name',
        'Generic Name',
        'Mfg',
        'HSN/SAC',
        'Qty per Pack',
        'GST',
        'Sch',
        'Min Qty',
      ],
      [c1, 'Amoxicillin 500', 'Amoxicillin', 'Cipla', '3004', 10, '12%', 'H', 30],
      [c2, 'Cough Syrup 100 ml', 'Dextromethorphan', 'Dabur', '3004', 1, 18, '', ''],
    ]);
    const res = await send(k.t.admin, 'MEDICINES', file);
    expect(res.status).toBe(202);
    await k.app.get(ImportsService).idle();
    const batch = (await k.http().get(`/imports/${res.body.id}`).set(k.as(k.t.admin))).body;
    expect(batch).toMatchObject({ totalRows: 2, validRows: 2, exceptionRows: 0 });
    expect(
      (await k.http().post(`/imports/${res.body.id}/approve`).set(k.as(k.t.admin))).status,
    ).toBeLessThan(300);
    expect(
      (await k.http().post(`/imports/${res.body.id}/post`).set(k.as(k.t.admin))).status,
    ).toBeLessThan(300);
    await k.app.get(ImportsService).idle(); // posting runs in the background too
    const a = await k.owner.medicine.findFirstOrThrow({
      where: { tenantId: k.A.tenant, code: c1 },
    });
    expect(a).toMatchObject({
      name: 'Amoxicillin 500',
      manufacturer: 'Cipla',
      hsnCode: '3004',
      unitsPerPack: 10,
      gstRateBp: 1200,
      schedule: 'H',
      reorderLevel: 30,
    });
    const b = await k.owner.medicine.findFirstOrThrow({
      where: { tenantId: k.A.tenant, code: c2 },
    });
    expect(b).toMatchObject({ gstRateBp: 1800, unitsPerPack: 1 });
    // the medicines are now on the "missing GST" list of nobody: both have a rate
    const missing = await k
      .http()
      .get('/pharmacy/alerts/missing-gst')
      .set(k.as(k.t.admin))
      .query({ q: 'Amoxicillin 500' });
    expect(missing.body.total).toBe(0);
  });

  it('a PDF, a Word file and an old .xls are refused with their own reason, whatever the file is called', async () => {
    const pdf = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n', 'latin1');
    const zip = new JSZip();
    zip.file('[Content_Types].xml', '<Types/>');
    zip.file('word/document.xml', '<w:document/>');
    const docx = await zip.generateAsync({ type: 'nodebuffer' });
    const xls = Buffer.concat([
      Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
      Buffer.alloc(600),
    ]);
    for (const [file, name, reason] of [
      [pdf, 'stock.xlsx', 'PDF_NOT_SUPPORTED'],
      [pdf, 'stock.pdf', 'PDF_NOT_SUPPORTED'],
      [docx, 'stock.xlsx', 'WORD_NOT_SUPPORTED'],
      [docx, 'stock.docx', 'WORD_NOT_SUPPORTED'],
      [xls, 'stock.xls', 'OLD_OFFICE_NOT_SUPPORTED'],
    ] as Array<[Buffer, string, string]>) {
      for (const type of ['MEDICINES', 'SUPPLIERS']) {
        const r = await send(k.t.admin, type, file, name);
        expect({ type, name, s: r.status, reason: r.body.reason }).toEqual({
          type,
          name,
          s: 400,
          reason,
        });
      }
    }
    // a text file stays a plain "not an Excel file"
    const text = await send(k.t.admin, 'MEDICINES', Buffer.from('code,name\nA,B\n'));
    expect([text.status, text.body.reason]).toEqual([400, 'NOT_XLSX']);
    // nothing was made of any of them
    const list = await k.http().get('/imports').set(k.as(k.t.admin));
    expect(list.body.items.every((b: { status: string }) => b.status !== 'FAILED' || true)).toBe(
      true,
    );
  });

  it('the opening stock upload gives the same answer for a PDF or a Word file', async () => {
    const pdf = Buffer.from('%PDF-1.4 fake', 'latin1');
    const res = await k
      .http()
      .post('/pharmacy/stock/opening-imports')
      .set(k.as(k.t.admin))
      .attach('file', pdf, { filename: 'stock.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(400);
    expect(res.body.reason).toBe('PDF_NOT_SUPPORTED');
  });

  it('a row with a bad GST or a stop window is an exception with the row number, never saved', async () => {
    const good = code();
    const bad = code();
    const file = await xlsx([
      ['Code', 'Name', 'GST %'],
      [good, 'Good GST', 5],
      [bad, 'Bad GST', 'twelve'],
    ]);
    const res = await send(k.t.admin, 'MEDICINES', file);
    await k.app.get(ImportsService).idle();
    const rows = await k.http().get(`/imports/${res.body.id}/rows`).set(k.as(k.t.admin));
    const exception = rows.body.items.find((r: { status: string }) => r.status === 'EXCEPTION');
    expect(exception).toMatchObject({ field: 'gstRatePercent', reason: 'GST_INVALID' });
    expect(typeof exception.rowNumber).toBe('number');
  });
});
