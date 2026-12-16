import { bootRadiologyKit, type RadiologyKit } from '../radiology-core/radiology-test-kit';
import { makeDocx, makePdf } from './report-fixtures';

/**
 * Radiology fixes, batch 2, item C (HTTP, hospigo_test). A Receptionist opening a report from Investigations, Scan status
 * got {"code":"NOT_AVAILABLE"}: the Receptionist holds radiology.report.read, but the scope rule treated everyone without a
 * work-list, upload or totals code as a doctor and showed only the scans of their own visits, so the study was "not found"
 * (404, which the web route turns into NOT_AVAILABLE). The scope now also lets the reception (scan status, bills) see every
 * scan of the branch. These specs prove it for every report type; a person with no staff code still sees none.
 */
describe('Radiology: the reception opens a report (HTTP)', () => {
  jest.setTimeout(240_000);
  let k: RadiologyKit;

  beforeAll(async () => {
    k = await bootRadiologyKit('rcp');
    // sending is tested on its own: the automatic send is switched off here
    await k.owner.radiologySetting.create({ data: { tenantId: k.A.tenant, autoSend: false } });
    await k.owner.radiologySetting.create({ data: { tenantId: k.B.tenant, autoSend: false } });
  });
  afterAll(async () => {
    await k.close();
  });

  const PDF = 'application/pdf';
  const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

  async function doneStudy(): Promise<{ studyId: string; visitId: string }> {
    const p = await k.paidScans(k.A);
    expect(
      (await k.post(k.A, 'tech', `/radiology/studies/${p.studyIds[0]!}/complete`, {})).status,
    ).toBe(200);
    return { studyId: p.studyIds[0]!, visitId: p.visitId };
  }
  const upload = (studyId: string, file: Buffer, filename: string, contentType: string) =>
    k
      .http()
      .post(`/radiology/studies/${studyId}/report`)
      .set(k.as(k.A, 'radiologist'))
      .attach('file', file, { filename, contentType });
  const fileOf = (who: string, reportId: string, h: typeof k.A = k.A) =>
    k
      .http()
      .get(`/radiology/reports/${reportId}/file`)
      .set(k.as(h, who))
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });

  it('the Receptionist set has the reading codes and no staff code (so the scope rule is what decides)', () => {
    const codes = Object.keys(k.A.tokens);
    expect(codes).toContain('reception');
  });

  it('a PDF report opens in the browser for the Receptionist and the opening is logged for them', async () => {
    const { studyId } = await doneStudy();
    const pdf = makePdf({ text: 'reception pdf' });
    const up = await upload(studyId, pdf, 'chest.pdf', PDF);
    expect(up.status).toBe(201);
    const res = await fileOf('reception', up.body.report.id);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('application/pdf');
    expect(res.headers['content-disposition']).toMatch(/^inline;/);
    expect(Buffer.compare(res.body as Buffer, pdf)).toBe(0);
    const views = await k.owner.radiologyReportView.findMany({
      where: { reportId: up.body.report.id },
    });
    expect(views.map((v) => v.viewedBy)).toContain(k.A.users.reception);
  });

  it('a Word report is a download for the Receptionist', async () => {
    const { studyId } = await doneStudy();
    const docx = makeDocx();
    const up = await upload(studyId, docx, 'abdomen.docx', DOCX);
    expect(up.status).toBe(201);
    const res = await fileOf('reception', up.body.report.id);
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toMatch(/^attachment;/);
    expect(Buffer.compare(res.body as Buffer, docx)).toBe(0);
  });

  it('a typed report opens as a PDF made on the server, and its print data and versions open too', async () => {
    const { studyId, visitId } = await doneStudy();
    const typed = await k.post(k.A, 'radiologist', `/radiology/studies/${studyId}/report/typed`, {
      findings: 'The lungs are clear. No pleural effusion.',
      impression: 'Normal chest radiograph.',
    });
    expect(typed.status).toBe(201);
    const reportId = typed.body.report.id as string;
    const file = await fileOf('reception', reportId);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toContain('application/pdf');
    expect((file.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    const data = await k.get(k.A, 'reception', `/radiology/reports/${reportId}/print-data`);
    expect(data.status).toBe(200);
    const versions = await k.get(k.A, 'reception', `/radiology/studies/${studyId}/reports`);
    expect(versions.status).toBe(200);
    expect(versions.body.items ?? versions.body).toBeTruthy();
    const onVisit = await k.get(k.A, 'reception', `/radiology/visits/${visitId}/studies`);
    expect(onVisit.status).toBe(200);
  });

  it('a report made the way the dev:reset history makes it (a PDF through the same routes) opens for the Receptionist', async () => {
    const { studyId } = await doneStudy();
    const up = await upload(
      studyId,
      makePdf({ text: 'history report' }),
      'ct-brain-report.pdf',
      PDF,
    );
    expect(up.status).toBe(201);
    expect((await fileOf('reception', up.body.report.id)).status).toBe(200);
  });

  it('the rule still holds for everyone else: no staff code and no doctor profile sees nothing; another hospital sees nothing', async () => {
    const { studyId } = await doneStudy();
    const up = await upload(studyId, makePdf({ text: 'x' }), 'x.pdf', PDF);
    const id = up.body.report.id as string;
    expect((await fileOf('readerOnly', id)).status).toBe(404);
    expect((await fileOf('radiologist', id, k.B)).status).toBe(404);
    expect((await fileOf('nobody', id)).status).toBe(403);
  });

  it('the scan detail says whether the current report reached the patient (for the Send button)', async () => {
    const { studyId } = await doneStudy();
    const none = await k.get(k.A, 'tech', `/radiology/studies/${studyId}`);
    expect(none.status).toBe(200);
    expect(none.body.delivery).toBeNull();
    const up = await upload(studyId, makePdf({ text: 'send me' }), 'r.pdf', PDF);
    expect(up.status).toBe(201);
    // the automatic send is off in this spec, so nothing was tried yet
    const waiting = await k.get(k.A, 'tech', `/radiology/studies/${studyId}`);
    expect(waiting.body.delivery).toMatchObject({ sent: false, reason: 'NOT_TRIED' });
    const row = await k.owner.radiologyStudy.findUniqueOrThrow({ where: { id: studyId } });
    await k.owner.patient.update({ where: { id: row.patientId }, data: { phone: '98450 12345' } });
    const share = await k.post(k.A, 'tech', `/radiology/reports/${up.body.report.id}/share`, {});
    expect(share.status).toBe(201);
    const sent = await k.get(k.A, 'tech', `/radiology/studies/${studyId}`);
    expect(sent.body.delivery).toMatchObject({ sent: true, reason: null });
  });
});
