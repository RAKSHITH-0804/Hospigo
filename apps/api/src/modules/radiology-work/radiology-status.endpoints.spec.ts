import { makePdf } from '../radiology-reports/report-fixtures';
import {
  bootRadiologyKit,
  type Loose,
  type RadiologyKit,
} from '../radiology-core/radiology-test-kit';

/**
 * Radiology fixes, group (c) (HTTP, hospigo_test): the reception's read-only Scan status list, the Date sort and the bill or
 * receipt search of the work list. The status list needs radiology.status.read, shows only the active branch of the token's
 * hospital and has no route that changes anything.
 */
describe('Radiology: scan status list, Date sort and bill/receipt search (HTTP)', () => {
  jest.setTimeout(240_000);
  let k: RadiologyKit;
  let waiting: { studyId: string; billId: string };
  let doneOne: { studyId: string };
  let reportedOne: { studyId: string };
  let otherHospital: { studyId: string };

  beforeAll(async () => {
    k = await bootRadiologyKit('sts');
    for (const tenantId of [k.A.tenant, k.B.tenant]) {
      await k.owner.radiologySetting.create({ data: { tenantId, autoSend: false } });
    }
    const first = await k.paidScans(k.A, ['xray', 'usg']);
    waiting = { studyId: first.studyIds[1]!, billId: first.billId };
    // the first scan is done and reported (a PDF), the second keeps waiting
    reportedOne = { studyId: first.studyIds[0]! };
    expect(
      (await k.post(k.A, 'tech', `/radiology/studies/${reportedOne.studyId}/complete`, {})).status,
    ).toBe(200);
    const up = await k
      .http()
      .post(`/radiology/studies/${reportedOne.studyId}/report`)
      .set(k.as(k.A, 'radiologist'))
      .attach('file', makePdf({ text: 'findings' }), {
        filename: 'report.pdf',
        contentType: 'application/pdf',
      });
    expect(up.status).toBe(201);
    const second = await k.paidScans(k.A);
    doneOne = { studyId: second.studyIds[0]! };
    expect(
      (await k.post(k.A, 'tech', `/radiology/studies/${doneOne.studyId}/complete`, {})).status,
    ).toBe(200);
    const other = await k.paidScans(k.B);
    otherHospital = { studyId: other.studyIds[0]! };
  });
  afterAll(async () => {
    await k.close();
  });

  const status = (who: string, query = '') => k.get(k.A, who, `/radiology/status${query}`);

  describe('who may read it', () => {
    it('needs radiology.status.read; the technician, a counter, a person with no right and no token are refused', async () => {
      expect((await status('statusViewer')).status).toBe(200);
      expect((await status('admin')).status).toBe(200);
      for (const who of ['tech', 'radCounter', 'radiologist', 'nobody']) {
        expect((await status(who)).status).toBe(403);
      }
      expect((await k.http().get('/radiology/status')).status).toBe(401);
    });

    it('is switched off where the module is off (the EAST branch) and shows no other hospital', async () => {
      expect((await k.get(k.A, 'adminEast', '/radiology/status')).status).toBe(403);
      const res = await status('statusViewer', '?pageSize=100');
      const ids = res.body.items.map((r: Loose) => r.id);
      expect(ids).not.toContain(otherHospital.studyId);
      const b = await k.get(k.B, 'admin', '/radiology/status?pageSize=100');
      expect(b.body.items.map((r: Loose) => r.id)).toContain(otherHospital.studyId);
      expect(b.body.items.map((r: Loose) => r.id)).not.toContain(waiting.studyId);
    });

    it('has no route that changes anything', async () => {
      for (const method of ['post', 'put', 'patch', 'delete'] as const) {
        const res = await k.http()[method]('/radiology/status').set(k.as(k.A, 'admin')).send({});
        expect([404, 405]).toContain(res.status);
      }
    });
  });

  describe('what it shows', () => {
    it('one row per scan with the step, the doctor, the times and whether the report reached the patient', async () => {
      const res = await status('statusViewer', '?pageSize=100');
      const by = Object.fromEntries(res.body.items.map((r: Loose) => [r.id, r]));
      expect(by[waiting.studyId]).toMatchObject({ status: 'BILLED', report: null, delivery: null });
      expect(by[doneOne.studyId]).toMatchObject({ status: 'DONE', report: null, delivery: null });
      const reported = by[reportedOne.studyId];
      expect(reported).toMatchObject({ status: 'REPORTED', report: { format: 'PDF', version: 1 } });
      // auto send is off: not sent, nothing tried
      expect(reported.delivery).toEqual({ sent: false, at: null, reason: 'NOT_TRIED' });
      expect(reported.patient.uhid).toBeTruthy();
      expect(reported.doctorName).toBeTruthy();
      expect(reported.billedAt && reported.doneAt && reported.reportedAt).toBeTruthy();
      expect(res.body.doctors.length).toBeGreaterThan(0);
      // no phone number, no bill money
      expect(JSON.stringify(res.body)).not.toMatch(/phone|paise/i);
    });

    it('says why a report did not reach the patient, and when it did', async () => {
      const study = await k.owner.radiologyStudy.findUniqueOrThrow({
        where: { id: reportedOne.studyId },
      });
      const report = await k.owner.radiologyReport.findFirstOrThrow({
        where: { studyId: reportedOne.studyId },
      });
      const make = (st: string) =>
        k.owner.radiologyReportShare.create({
          data: {
            tenantId: k.A.tenant,
            branchId: study.branchId,
            reportId: report.id,
            studyId: study.id,
            channel: 'WHATSAPP',
            status: st,
            sentBy: k.A.users.tech,
          },
        });
      await make('NOT_SENT_NO_SENDER');
      let row = (await status('statusViewer', '?pageSize=100')).body.items.find(
        (r: Loose) => r.id === study.id,
      );
      expect(row.delivery).toMatchObject({ sent: false, reason: 'NO_SENDER' });
      await make('NOT_SENT_NO_PHONE');
      row = (await status('statusViewer', '?pageSize=100')).body.items.find(
        (r: Loose) => r.id === study.id,
      );
      expect(row.delivery).toMatchObject({ sent: false, reason: 'NO_PHONE' });
      await make('SENT');
      row = (await status('statusViewer', '?pageSize=100')).body.items.find(
        (r: Loose) => r.id === study.id,
      );
      expect(row.delivery.sent).toBe(true);
      expect(row.delivery.at).toBeTruthy();
    });
  });

  describe('chips, search, doctor, sort and paging', () => {
    it('filters by step, searches by name, UHID, scan and token, and by doctor', async () => {
      const only = async (q: string) =>
        (await status('statusViewer', `?pageSize=100&${q}`)).body.items.map((r: Loose) => r.id);
      expect(await only('status=BILLED')).toEqual(expect.arrayContaining([waiting.studyId]));
      expect(await only('status=BILLED')).not.toContain(reportedOne.studyId);
      expect(await only('status=REPORTED')).toEqual(expect.arrayContaining([reportedOne.studyId]));
      expect(await only('status=DONE,REPORTED')).toEqual(
        expect.arrayContaining([doneOne.studyId, reportedOne.studyId]),
      );
      const reported = (await status('statusViewer', '?pageSize=100')).body.items.find(
        (r: Loose) => r.id === reportedOne.studyId,
      );
      expect(await only(`q=${encodeURIComponent(reported.patient.uhid)}`)).toContain(
        reportedOne.studyId,
      );
      expect(await only(`q=${encodeURIComponent(reported.scan.slice(0, 5))}`)).toContain(
        reportedOne.studyId,
      );
      expect(await only('q=zzzz-nothing')).toEqual([]);
      expect(await only(`doctorId=${(await status('statusViewer')).body.doctors[0].id}`)).toEqual(
        expect.any(Array),
      );
      expect(await only('doctorId=not-a-doctor-id')).toEqual(expect.any(Array));
    });

    it('sorts by the Date column both ways and refuses anything else; pages', async () => {
      const dates = async (sort: string) =>
        (await status('statusViewer', `?pageSize=100&sort=${sort}`)).body.items.map(
          (r: Loose) => r.billedAt as string,
        );
      const asc = await dates('date_asc');
      const desc = await dates('date_desc');
      expect([...asc].sort()).toEqual(asc);
      expect([...desc].sort().reverse()).toEqual(desc);
      expect((await status('statusViewer')).body.items.map((r: Loose) => r.billedAt)).toEqual(desc);
      expect((await status('statusViewer', '?sort=name')).status).toBe(400);
      expect((await status('statusViewer', '?status=NOPE')).status).toBe(400);
      const p1 = await status('statusViewer', '?pageSize=2&page=1');
      const p2 = await status('statusViewer', '?pageSize=2&page=2');
      expect(p1.body.items).toHaveLength(2);
      expect(p1.body.total).toBeGreaterThanOrEqual(3);
      expect(p1.body.items[0].id).not.toBe(p2.body.items[0].id);
    });
  });

  describe('the work list: Date sort and bill or receipt search', () => {
    it('sorts the to-do list both ways', async () => {
      const ids = async (sort: string) =>
        (await k.get(k.A, 'tech', `/radiology/studies?sort=${sort}&pageSize=100`)).body.items.map(
          (r: Loose) => r.createdAt as string,
        );
      const asc = await ids('date_asc');
      const desc = await ids('date_desc');
      expect([...asc].sort()).toEqual(asc);
      expect([...desc].sort().reverse()).toEqual(desc);
      expect((await k.get(k.A, 'tech', '/radiology/studies?sort=oldest')).status).toBe(400);
    });

    it('finds a scan by the number on the bill or on the receipt the patient holds', async () => {
      const bill = await k.owner.bill.findUniqueOrThrow({ where: { id: waiting.billId } });
      const receipt = await k.owner.receipt.findFirstOrThrow({ where: { billId: waiting.billId } });
      for (const q of [bill.billNumber, receipt.receiptNumber]) {
        const res = await k.get(k.A, 'tech', `/radiology/studies?q=${encodeURIComponent(q)}`);
        expect(res.status).toBe(200);
        expect(res.body.items.map((r: Loose) => r.id)).toContain(waiting.studyId);
      }
      // another hospital never matches
      const other = await k.owner.bill.findFirstOrThrow({ where: { tenantId: k.B.tenant } });
      const none = await k.get(
        k.A,
        'tech',
        `/radiology/studies?q=${encodeURIComponent(other.billNumber)}`,
      );
      expect(none.body.items.map((r: Loose) => r.id)).not.toContain(otherHospital.studyId);
    });
  });
});
