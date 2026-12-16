import {
  bootRadiologyKit,
  type Loose,
  type RadiologyKit,
} from '../radiology-core/radiology-test-kit';
import { makePdf } from './report-fixtures';

/**
 * Radiology batch 2, item E (HTTP + database, hospigo_test): what the patient page needs.
 *   - GET /radiology/patients/:id/reports: every scan and report of one patient across all visits and reception orders
 *     (the Reports tab). Staff who see every scan of the branch see all of them; a doctor who may read any patient's
 *     history sees all too; another doctor sees only their own visits' scans; a person with the report code but no
 *     patient-registry right is refused.
 *   - GET /patients/:id/visits/:visitId/summary: the read-only Consultation view of one completed visit (a normal visit and,
 *     later, a Report review visit). A reception scan order has none.
 */
describe('Radiology: the patient page (HTTP)', () => {
  jest.setTimeout(300_000);
  let k: RadiologyKit;

  beforeAll(async () => {
    k = await bootRadiologyKit('ppg');
    // the automatic send is tested on its own
    await k.owner.radiologySetting.create({ data: { tenantId: k.A.tenant, autoSend: false } });
    await k.owner.radiologySetting.create({ data: { tenantId: k.B.tenant, autoSend: false } });
  });
  afterAll(async () => {
    await k.close();
  });

  const upload = (studyId: string) =>
    k
      .http()
      .post(`/radiology/studies/${studyId}/report`)
      .set(k.as(k.A, 'radiologist'))
      .attach('file', makePdf({ text: `report ${studyId}` }), {
        filename: 'report.pdf',
        contentType: 'application/pdf',
      });
  const fileStatus = async (who: string, reportId: string) =>
    (await k.http().get(`/radiology/reports/${reportId}/file`).set(k.as(k.A, who))).status;

  /** A doctor's visit with one scan, finished and reported. Returns the patient too. */
  async function reportedScan(): Promise<{
    patientId: string;
    visitId: string;
    studyId: string;
    reportId: string;
  }> {
    const p = await k.paidScans(k.A);
    const studyId = p.studyIds[0]!;
    expect((await k.post(k.A, 'tech', `/radiology/studies/${studyId}/complete`, {})).status).toBe(
      200,
    );
    const up = await upload(studyId);
    expect(up.status).toBe(201);
    const row = await k.owner.radiologyStudy.findUniqueOrThrow({ where: { id: studyId } });
    return {
      patientId: row.patientId,
      visitId: p.visitId,
      studyId,
      reportId: up.body.report.id as string,
    };
  }

  /** A second scan of the SAME patient, raised at the reception with no doctor (a walk-in), finished and reported. */
  async function walkInScan(patientId: string) {
    const created = await k.post(k.A, 'reception', '/radiology/orders/reception', {
      patientId,
      chargeItemIds: [k.A.items.xray!],
      emergency: false,
      idempotencyKey: k.uniq('KEY-PP'),
    });
    expect(created.status).toBe(201);
    const visitId = created.body.visitId as string;
    const list = await k.get(k.A, 'reception', `/opd/visits/${visitId}/investigations`);
    const billed = await k.post(k.A, 'reception', `/radiology/investigations/${visitId}/bills`, {
      orderIds: list.body.orders.map((o: Loose) => o.id),
      idempotencyKey: k.uniq('KEY-PPB'),
    });
    expect(billed.status).toBe(201);
    const studyId = billed.body.scans[0].id as string;
    expect((await k.post(k.A, 'tech', `/radiology/studies/${studyId}/complete`, {})).status).toBe(
      200,
    );
    const up = await upload(studyId);
    expect(up.status).toBe(201);
    return { visitId, studyId, reportId: up.body.report.id as string };
  }

  const reports = (who: string, patientId: string, query = '', h: typeof k.A = k.A) =>
    k.get(h, who, `/radiology/patients/${patientId}/reports${query}`);

  describe('GET /radiology/patients/:id/reports (the Reports tab)', () => {
    it('401 without a token; 403 without the report code; 403 with the report code but no patient-registry right', async () => {
      const first = await reportedScan();
      expect((await k.http().get(`/radiology/patients/${first.patientId}/reports`)).status).toBe(
        401,
      );
      expect((await reports('nobody', first.patientId)).status).toBe(403);
      // readerOnly holds radiology.report.read but cannot open the patient record
      expect((await reports('readerOnly', first.patientId)).status).toBe(403);
    });

    it('the reception sees the scans of ALL visits and reception orders of the patient, with the walk-in marked', async () => {
      const first = await reportedScan();
      const second = await walkInScan(first.patientId);
      const res = await reports('reception', first.patientId);
      expect(res.status).toBe(200);
      expect(res.body.total).toBe(2);
      const byId = new Map<string, Loose>(res.body.items.map((i: Loose) => [i.id, i]));
      const a = byId.get(first.studyId)!;
      const b = byId.get(second.studyId)!;
      expect(a.report.id).toBe(first.reportId);
      expect(a.doctorName).toEqual(expect.any(String));
      expect(a.orderType).toBe('NEW');
      expect(a.status).toBe('REPORTED');
      expect(b.report.id).toBe(second.reportId);
      // a walk-in has no doctor
      expect(b.doctorName).toBeNull();
      expect(b.orderType).toBe('SCAN_ORDER');
      // newest first
      expect(res.body.items[0].id).toBe(second.studyId);
    });

    it('a scan that has no report yet is listed with its status and no report', async () => {
      const p = await k.paidScans(k.A);
      const row = await k.owner.radiologyStudy.findUniqueOrThrow({
        where: { id: p.studyIds[0]! },
      });
      const res = await reports('reception', row.patientId);
      expect(res.status).toBe(200);
      expect(res.body.items[0]).toMatchObject({
        id: p.studyIds[0],
        status: 'BILLED',
        report: null,
      });
    });

    it('a doctor sees only the scans of their own visits; another doctor sees none of them', async () => {
      const first = await reportedScan();
      const second = await walkInScan(first.patientId);
      // 'doc' is the doctor of the first visit; the walk-in has no doctor
      const own = await reports('doc', first.patientId);
      expect(own.status).toBe(200);
      expect(own.body.items.map((i: Loose) => i.id)).toEqual([first.studyId]);
      expect(own.body.total).toBe(1);
      const other = await reports('doc2', first.patientId);
      expect(other.status).toBe(200);
      expect(other.body.total).toBe(0);
      expect(other.body.items).toEqual([]);
      expect(second.studyId).toBeTruthy();
    });

    it("a doctor who may read any patient's whole history sees ALL the reports of the patient, and may open them", async () => {
      const first = await reportedScan();
      const second = await walkInScan(first.patientId);
      const res = await reports('docHistory', first.patientId);
      expect(res.status).toBe(200);
      expect(res.body.items.map((i: Loose) => i.id).sort()).toEqual(
        [first.studyId, second.studyId].sort(),
      );
      // the same right opens the files (the visit of another doctor, and a walk-in with no doctor)
      expect(await fileStatus('docHistory', first.reportId)).toBe(200);
      expect(await fileStatus('docHistory', second.reportId)).toBe(200);
      // the doctor without that right still cannot open them
      expect(await fileStatus('doc2', first.reportId)).toBe(404);
    });

    it('another hospital and another branch see nothing of this patient', async () => {
      const first = await reportedScan();
      // hospital B: the patient does not exist there (row level security)
      expect((await reports('reception', first.patientId, '', k.B)).status).toBe(404);
      // a Radiology admin of the east branch (no patient-registry right, module off there)
      const east = await reports('adminEast', first.patientId);
      expect([403, 404]).toContain(east.status);
    });

    it('is paginated and sorted newest first', async () => {
      const first = await reportedScan();
      const second = await walkInScan(first.patientId);
      const page1 = await reports('reception', first.patientId, '?page=1&pageSize=1');
      expect(page1.body).toMatchObject({ total: 2, page: 1, pageSize: 1 });
      expect(page1.body.items).toHaveLength(1);
      expect(page1.body.items[0].id).toBe(second.studyId);
      const page2 = await reports('reception', first.patientId, '?page=2&pageSize=1');
      expect(page2.body.items.map((i: Loose) => i.id)).toEqual([first.studyId]);
      // a silly page size is cut to the largest allowed one, never an error
      expect((await reports('reception', first.patientId, '?pageSize=100000')).status).toBe(200);
    });

    it("a report of the doctor's own visit still shows the new-report notice to that doctor (the history right does not remove it)", async () => {
      const first = await reportedScan();
      const onVisit = await k.get(k.A, 'doc', `/radiology/visits/${first.visitId}/studies`);
      expect(onVisit.status).toBe(200);
      expect(onVisit.body.items[0].report.unseen).toBe(true);
    });
  });

  describe('GET /patients/:id/visits/:visitId/summary (the Consultation view)', () => {
    /** A visit completed through the real doctor routes: note, prescription, a scan ordered. */
    async function completedVisit(
      withPen = false,
    ): Promise<{ patientId: string; visitId: string }> {
      const v = await k.consulting(k.A);
      const note = await k.put(k.A, 'doc', `/opd/visits/${v.id}/consultation`, {
        complaints: 'Cough for three days',
        diagnosis: 'Viral bronchitis',
        advice: 'Rest and fluids',
      });
      expect(note.status).toBe(200);
      expect(
        (
          await k.put(k.A, 'doc', `/opd/visits/${v.id}/prescription`, {
            items: [
              {
                medicineName: 'Tab Paracetamol 500 mg',
                dose: '1 tablet',
                frequency: 'twice a day',
                duration: '3 days',
              },
            ],
          })
        ).status,
      ).toBe(200);
      expect((await k.order(k.A, v.id, [k.A.items.xray!])).status).toBe(200);
      if (withPen) {
        const pen = await k.put(k.A, 'doc', `/opd/visits/${v.id}/consultation/ink/advice`, {
          strokes: {
            v: 1,
            width: 800,
            height: 600,
            lineHeight: 52,
            strokes: [
              {
                pts: [
                  [10, 20, 0.5, 0],
                  [60, 30, 0.6, 10],
                  [110, 22, 0.5, 20],
                ],
              },
            ],
          },
        });
        expect(pen.status).toBe(200);
      }
      expect((await k.post(k.A, 'doc', `/opd/visits/${v.id}/complete`)).status).toBe(200);
      const row = await k.owner.opdVisit.findUniqueOrThrow({ where: { id: v.id } });
      return { patientId: row.patientId, visitId: v.id };
    }
    const summary = (who: string, patientId: string, visitId: string, h: typeof k.A = k.A) =>
      k.get(h, who, `/patients/${patientId}/visits/${visitId}/summary`);

    it('401 without a token; 403 without the print or history right', async () => {
      const c = await completedVisit();
      expect(
        (await k.http().get(`/patients/${c.patientId}/visits/${c.visitId}/summary`)).status,
      ).toBe(401);
      for (const who of ['nobody', 'tech', 'readerOnly']) {
        const res = await summary(who, c.patientId, c.visitId);
        expect([who, res.status]).toEqual([who, 403]);
      }
    });

    it('the Receptionist starting set holds the print right, so it reads the summary of a visit of the branch like it prints it', async () => {
      const c = await completedVisit();
      expect((await summary('reception', c.patientId, c.visitId)).status).toBe(200);
    });

    it('the print right (nurse) reads a completed visit of the active branch: symptoms, diagnosis, advice, prescription and the tests ordered', async () => {
      const c = await completedVisit();
      const res = await summary('printer', c.patientId, c.visitId);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        visitId: c.visitId,
        visitType: 'NEW',
        consultation: {
          complaints: 'Cough for three days',
          diagnosis: 'Viral bronchitis',
          advice: 'Rest and fluids',
        },
        ink: {},
      });
      expect(res.body.prescription).toHaveLength(1);
      expect(res.body.prescription[0].medicineName).toBe('Tab Paracetamol 500 mg');
      expect(res.body.tests).toEqual([{ name: expect.any(String), status: 'ORDERED' }]);
      expect(res.body.doctor.name).toEqual(expect.any(String));
    });

    it('the history right reads the visit too (any branch), and the pen writing comes back as strokes', async () => {
      const c = await completedVisit(true);
      const res = await summary('docHistory', c.patientId, c.visitId);
      expect(res.status).toBe(200);
      expect(res.body.ink.advice.strokes).toHaveLength(1);
      expect(res.body.ink.advice.width).toBe(800);
    });

    it('the print right never reaches another branch; another hospital sees nothing', async () => {
      const c = await completedVisit();
      const east = await summary('printerEast', c.patientId, c.visitId);
      expect([403, 404]).toContain(east.status);
      // hospital B has no such patient or visit
      expect((await summary('printer', c.patientId, c.visitId, k.B)).status).toBe(404);
    });

    it('a visit that is not completed is refused (409), so nobody reads a draft; a wrong patient id answers 404', async () => {
      const draft = await k.consulting(k.A);
      const row = await k.owner.opdVisit.findUniqueOrThrow({ where: { id: draft.id } });
      const res = await summary('printer', row.patientId, draft.id);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('VISIT_NOT_COMPLETED');
      const c = await completedVisit();
      expect((await summary('printer', row.patientId, c.visitId)).status).toBe(404);
      expect((await summary('printer', c.patientId, 'bad id!')).status).toBe(400);
    });

    it('a reception scan order has no consultation: 404', async () => {
      const patientId = await k.newPatient(k.A);
      const created = await k.post(k.A, 'reception', '/radiology/orders/reception', {
        patientId,
        chargeItemIds: [k.A.items.xray!],
        emergency: false,
        idempotencyKey: k.uniq('KEY-PPS'),
      });
      expect(created.status).toBe(201);
      expect((await summary('docHistory', patientId, created.body.visitId as string)).status).toBe(
        404,
      );
    });

    it('every read is audited with ids only (never the text), and a history reader is written to the patient access log', async () => {
      const c = await completedVisit();
      expect((await summary('printer', c.patientId, c.visitId)).status).toBe(200);
      expect((await summary('docHistory', c.patientId, c.visitId)).status).toBe(200);
      const rows = await k.owner.auditLog.findMany({
        where: {
          tenantId: k.A.tenant,
          action: 'OPD_CONSULTATION_SUMMARY_READ',
          entityId: c.visitId,
        },
      });
      expect(rows).toHaveLength(2);
      expect(JSON.stringify(rows.map((r) => r.metadata))).not.toMatch(/bronchitis|Paracetamol/);
      const logged = await k.owner.patientViewLog.count({
        where: { tenantId: k.A.tenant, patientId: c.patientId, viewerUserId: k.A.users.docHistory },
      });
      expect(logged).toBe(1);
      // the print right is not the history right: no access-log row for the nurse
      expect(
        await k.owner.patientViewLog.count({
          where: { tenantId: k.A.tenant, patientId: c.patientId, viewerUserId: k.A.users.printer },
        }),
      ).toBe(0);
    });
  });
});
