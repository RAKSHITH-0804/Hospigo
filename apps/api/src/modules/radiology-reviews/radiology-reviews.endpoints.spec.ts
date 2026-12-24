import {
  bootRadiologyKit,
  type Loose,
  type RadiologyKit,
} from '../radiology-core/radiology-test-kit';
import { makePdf } from '../radiology-reports/report-fixtures';

/**
 * Radiology batch 2, item F (HTTP + database, hospigo_test): the Report review visit. A patient returns with a ready scan
 * report; the old consultation is completed and locked, so the reception or a nurse raises a visit of type REPORT_REVIEW
 * linked to it: no token, no fee, no bill, written WAITING for the doctor of the earlier visit.
 *   - who may raise it, and that a nurse sees only that a report is ready;
 *   - the free window (the hospital's follow-up days, from the completion of the consultation that ordered the scan);
 *   - the WHOLE flow of a tokenless, billless visit: queue, start, note, prescription, tests billed, completed;
 *   - the prescription reaches the Pharmacy inbox like a normal visit's;
 *   - it is not a new patient, a visit count, a doctor fee or revenue;
 *   - the database checks that were loosened still apply to every other visit type.
 */
describe('Radiology: Report review visit (HTTP + database)', () => {
  jest.setTimeout(300_000);
  let k: RadiologyKit;

  beforeAll(async () => {
    k = await bootRadiologyKit('rvw');
    // the automatic send is tested on its own
    await k.owner.radiologySetting.create({ data: { tenantId: k.A.tenant, autoSend: false } });
    await k.owner.radiologySetting.create({ data: { tenantId: k.B.tenant, autoSend: false } });
  });
  afterAll(async () => {
    await k.close();
  });

  const upload = (studyId: string, h = k.A) =>
    k
      .http()
      .post(`/radiology/studies/${studyId}/report`)
      .set(k.as(h, 'radiologist'))
      .attach('file', makePdf({ text: `report ${studyId}` }), {
        filename: 'report.pdf',
        contentType: 'application/pdf',
      });

  /** Write a note and a prescription, optionally order tests, and complete the visit through the real doctor routes. */
  async function finishConsultation(visitId: string, who = 'doc', itemIds: string[] = []) {
    expect(
      (
        await k.put(k.A, who, `/opd/visits/${visitId}/consultation`, {
          complaints: 'Pain in the right knee for two weeks',
          diagnosis: 'Suspected osteoarthritis',
          advice: 'Rest the joint, review with the report',
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await k.put(k.A, who, `/opd/visits/${visitId}/prescription`, {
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
    if (itemIds.length > 0) {
      expect((await k.order(k.A, visitId, itemIds)).status).toBe(200);
    }
  }

  /**
   * A patient whose consultation is completed, whose scan was billed at the reception, taken, and reported: the situation
   * of a patient who comes back with the report. Returns the ordering (completed) visit.
   */
  async function reportedConsultation(): Promise<{
    patientId: string;
    visitId: string;
    studyId: string;
  }> {
    const v = await k.consulting(k.A);
    await finishConsultation(v.id, 'doc', [k.A.items.xray!]);
    expect((await k.post(k.A, 'doc', `/opd/visits/${v.id}/complete`)).status).toBe(200);
    const list = await k.get(k.A, 'reception', `/opd/visits/${v.id}/investigations`);
    const billed = await k.post(k.A, 'reception', `/radiology/investigations/${v.id}/bills`, {
      orderIds: list.body.orders.map((o: Loose) => o.id),
      idempotencyKey: k.uniq('KEY-RVB'),
    });
    expect(billed.status).toBe(201);
    const studyId = billed.body.scans[0].id as string;
    expect((await k.post(k.A, 'tech', `/radiology/studies/${studyId}/complete`, {})).status).toBe(
      200,
    );
    expect((await upload(studyId)).status).toBe(201);
    const row = await k.owner.opdVisit.findUniqueOrThrow({ where: { id: v.id } });
    return { patientId: row.patientId, visitId: v.id, studyId };
  }

  const candidates = (who: string, q: string, h = k.A) =>
    k.get(h, who, `/radiology/report-reviews/candidates?q=${encodeURIComponent(q)}`);
  const raise = (who: string, body: Loose, h = k.A) =>
    k.post(h, who, '/radiology/report-reviews', body);
  const uhidOf = async (patientId: string) =>
    (await k.owner.patient.findUniqueOrThrow({ where: { id: patientId } })).uhid;

  describe('who may raise it, and what a nurse sees', () => {
    it('401 without a token; 403 for a person without the code (technician, doctor, counter, nobody)', async () => {
      const c = await reportedConsultation();
      expect((await k.http().get('/radiology/report-reviews/candidates?q=ab')).status).toBe(401);
      expect((await k.http().post('/radiology/report-reviews').send({})).status).toBe(401);
      for (const who of ['tech', 'doc', 'radCounter', 'nobody', 'statusViewer']) {
        expect([who, (await candidates(who, 'RD')).status]).toEqual([who, 403]);
        expect([who, (await raise(who, { patientId: c.patientId })).status]).toEqual([who, 403]);
      }
    });

    it('the real Receptionist and the real Nurse sets hold the code', async () => {
      const c = await reportedConsultation();
      const uhid = await uhidOf(c.patientId);
      for (const who of ['reception', 'nurse']) {
        const res = await candidates(who, uhid);
        expect([who, res.status]).toEqual([who, 200]);
        expect(res.body.items).toHaveLength(1);
      }
    });

    it('the nurse sees ONLY that a report is ready: no scan name, no report, no money', async () => {
      const c = await reportedConsultation();
      const res = await candidates('nurse', await uhidOf(c.patientId));
      expect(res.status).toBe(200);
      const item = res.body.items[0];
      expect(Object.keys(item).sort()).toEqual(
        ['doctorName', 'eligible', 'orderingVisitId', 'patient', 'reason', 'reportReady'].sort(),
      );
      expect(Object.keys(item.patient).sort()).toEqual(['id', 'name', 'uhid']);
      expect(item.reportReady).toBe(true);
      const text = JSON.stringify(res.body);
      expect(text).not.toMatch(/X-ray|XR-CHEST|report\.pdf|Paise|bill|sha256/i);
    });

    it('a short search answers nothing; a patient whose scan is only billed (no report yet) is not listed', async () => {
      expect((await candidates('reception', 'R')).body.items).toEqual([]);
      const p = await k.paidScans(k.A);
      const row = await k.owner.radiologyStudy.findUniqueOrThrow({ where: { id: p.studyIds[0]! } });
      const none = await candidates('reception', await uhidOf(row.patientId));
      expect(none.body.items).toEqual([]);
    });
  });

  describe('what it makes', () => {
    it('a WAITING REPORT_REVIEW visit: no token, no bill, the earlier visit and its doctor, who and when recorded', async () => {
      const c = await reportedConsultation();
      const res = await raise('reception', { patientId: c.patientId });
      expect(res.status).toBe(201);
      expect(res.body.replayed).toBe(false);
      const visit = await k.owner.opdVisit.findUniqueOrThrow({
        where: { id: res.body.visitId },
        include: { bills: true },
      });
      expect(visit).toMatchObject({
        visitType: 'REPORT_REVIEW',
        status: 'WAITING',
        tokenNo: null,
        tokenDate: null,
        consultationStartedAt: null,
        previousVisitId: c.visitId,
        doctorProfileId: k.A.doctorProfile,
        patientId: c.patientId,
        createdBy: k.A.users.reception,
      });
      expect(visit.queuedAt).not.toBeNull();
      expect(visit.createdAt).toBeInstanceOf(Date);
      expect(visit.bills).toHaveLength(0);
      // the old consultation is not touched
      const old = await k.owner.opdVisit.findUniqueOrThrow({ where: { id: c.visitId } });
      expect(old.status).toBe('COMPLETED');
      // field names and ids only
      const audit = await k.owner.auditLog.findFirstOrThrow({
        where: { entityId: visit.id, action: 'RADIOLOGY_REPORT_REVIEW_CREATE' },
      });
      expect(audit.metadata).toEqual({ previousVisitId: c.visitId });
    });

    it('the nurse can raise it too; it is allowed on the same day even when the patient already has a visit today', async () => {
      const c = await reportedConsultation();
      const other = await k.post(k.A, 'recv', '/opd/visits', {
        patientId: c.patientId,
        doctorProfileId: k.A.doctorProfile,
        visitType: 'NEW',
        idempotencyKey: k.uniq('KEY-RVS'),
      });
      expect([200, 201]).toContain(other.status);
      const res = await raise('nurse', { patientId: c.patientId });
      expect(res.status).toBe(201);
      const visit = await k.owner.opdVisit.findUniqueOrThrow({ where: { id: res.body.visitId } });
      expect(visit.createdBy).toBe(k.A.users.nurse);
    });

    it('a repeated click and two clicks at the same moment make ONE visit', async () => {
      const c = await reportedConsultation();
      const [a, b] = await Promise.all([
        raise('reception', { patientId: c.patientId }),
        raise('reception', { patientId: c.patientId }),
      ]);
      expect([a.status, b.status]).toEqual([201, 201]);
      expect(a.body.visitId).toBe(b.body.visitId);
      const again = await raise('reception', { patientId: c.patientId });
      expect(again.body).toEqual({ replayed: true, visitId: a.body.visitId });
      expect(
        await k.owner.opdVisit.count({
          where: { patientId: c.patientId, visitType: 'REPORT_REVIEW' },
        }),
      ).toBe(1);
      // once raised, the search says so
      const after = await candidates('reception', await uhidOf(c.patientId));
      expect(after.body.items[0]).toMatchObject({ eligible: false, reason: 'ALREADY_RAISED' });
    });
  });

  describe('when it is NOT free', () => {
    it('a walk-in or emergency scan order (no consultation) has no free review: 409 and the screen says to raise a paid visit', async () => {
      const patientId = await k.newPatient(k.A);
      const created = await k.post(k.A, 'reception', '/radiology/orders/reception', {
        patientId,
        chargeItemIds: [k.A.items.xray!],
        emergency: true,
        idempotencyKey: k.uniq('KEY-RVW'),
      });
      expect(created.status).toBe(201);
      const visitId = created.body.visitId as string;
      const list = await k.get(k.A, 'reception', `/opd/visits/${visitId}/investigations`);
      const billed = await k.post(k.A, 'reception', `/radiology/investigations/${visitId}/bills`, {
        orderIds: list.body.orders.map((o: Loose) => o.id),
        idempotencyKey: k.uniq('KEY-RVWB'),
      });
      const studyId = billed.body.scans[0].id as string;
      await k.post(k.A, 'tech', `/radiology/studies/${studyId}/complete`, {});
      expect((await upload(studyId)).status).toBe(201);
      const res = await candidates('reception', await uhidOf(patientId));
      expect(res.body.items[0]).toMatchObject({
        reportReady: true,
        eligible: false,
        orderingVisitId: null,
        reason: 'NO_RECENT_CONSULTATION',
      });
      const refused = await raise('reception', { patientId });
      expect(refused.status).toBe(409);
      expect(refused.body.reason).toBe('NO_RECENT_CONSULTATION');
      expect(
        await k.owner.opdVisit.count({ where: { patientId, visitType: 'REPORT_REVIEW' } }),
      ).toBe(0);
    });

    it('no report ready: 409 NO_REPORT_READY; a patient of another hospital is not found the same way', async () => {
      const lonely = await k.newPatient(k.A);
      const none = await raise('reception', { patientId: lonely });
      expect([none.status, none.body.reason]).toEqual([409, 'NO_REPORT_READY']);
      const c = await reportedConsultation();
      const foreign = await raise('reception', { patientId: c.patientId }, k.B);
      expect([foreign.status, foreign.body.reason]).toEqual([409, 'NO_REPORT_READY']);
      expect((await candidates('reception', await uhidOf(c.patientId), k.B)).body.items).toEqual(
        [],
      );
    });

    it('a bad body is a 400', async () => {
      expect((await raise('reception', {})).status).toBe(400);
      expect((await raise('reception', { patientId: 'not a valid id' })).status).toBe(400);
      const c = await reportedConsultation();
      expect(
        (await raise('reception', { patientId: c.patientId, orderingVisitId: 'no spaces allowed' }))
          .status,
      ).toBe(400);
    });

    it('past the follow-up days counted from the completion of the consultation that ordered the scan: not free', async () => {
      const c = await reportedConsultation();
      const days = 7; // the kit hospital's follow-up days
      try {
        k.clock.set(new Date(Date.now() + (days + 2) * 86_400_000));
        // tokens are signed again for the later moment
        const late = await candidates('reception', await uhidOf(c.patientId));
        if (late.status === 401) {
          throw new Error('tokens expired with the clock: sign them again for the later moment');
        }
        expect(late.body.items[0]).toMatchObject({
          eligible: false,
          reason: 'NO_RECENT_CONSULTATION',
        });
        const refused = await raise('reception', { patientId: c.patientId });
        expect([refused.status, refused.body.reason]).toEqual([409, 'NO_RECENT_CONSULTATION']);
      } finally {
        k.clock.set(new Date());
      }
      // back inside the window it is free again
      expect((await raise('reception', { patientId: c.patientId })).status).toBe(201);
    });
  });

  describe('the whole flow of a tokenless, billless visit', () => {
    it('queue strip, start, note, prescription, tests billed at the reception, completed', async () => {
      const c = await reportedConsultation();
      const raised = await raise('reception', { patientId: c.patientId });
      const id = raised.body.visitId as string;

      // it is in the doctor's queue, with no token, tagged with its type
      const queue = await k.get(k.A, 'doc', '/opd/queue');
      expect(queue.status).toBe(200);
      const row = queue.body.items.find((i: Loose) => i.id === id);
      expect(row).toMatchObject({
        id,
        status: 'WAITING',
        visitType: 'REPORT_REVIEW',
        previousVisitId: c.visitId,
        token: null,
      });
      // another doctor does not see it
      const other = await k.get(k.A, 'doc2', '/opd/queue');
      expect(other.body.items.find((i: Loose) => i.id === id)).toBeUndefined();
      expect((await k.post(k.A, 'doc2', `/opd/visits/${id}/start`)).status).toBe(404);

      // starts
      const started = await k.post(k.A, 'doc', `/opd/visits/${id}/start`);
      expect(started.status).toBe(200);
      expect(started.body.visit).toMatchObject({ status: 'IN_CONSULTATION', token: null });
      // note, prescription and a lab test ordered on the review visit
      await finishConsultation(id, 'doc', [k.A.items.labA!]);

      // the test is billed at the reception the normal way (the lab desk)
      const orders = await k.get(k.A, 'recvLab', `/opd/visits/${id}/investigations`);
      expect(orders.status).toBe(200);
      const labBill = await k.post(k.A, 'recvLab', `/opd/visits/${id}/investigation-bills`, {
        orderIds: orders.body.orders.map((o: Loose) => o.id),
        idempotencyKey: k.uniq('KEY-RVL'),
        expectedTotalPaise: 30_000,
      });
      expect(labBill.status).toBe(201);
      expect(labBill.body.bill).toMatchObject({ billType: 'INVESTIGATION', totalPaise: 30_000 });

      // completes
      const done = await k.post(k.A, 'doc', `/opd/visits/${id}/complete`);
      expect(done.status).toBe(200);
      const visit = await k.owner.opdVisit.findUniqueOrThrow({
        where: { id },
        include: { bills: true },
      });
      expect(visit).toMatchObject({
        status: 'COMPLETED',
        tokenNo: null,
        visitType: 'REPORT_REVIEW',
      });
      expect(visit.consultationStartedAt).not.toBeNull();
      expect(visit.completedAt).not.toBeNull();
      // the only bill is the tests bill: there is no consultation bill and no fee
      expect(visit.bills.map((b) => b.billType)).toEqual(['INVESTIGATION']);
      // the earlier consultation is still as it was
      const old = await k.owner.opdVisit.findUniqueOrThrow({ where: { id: c.visitId } });
      expect(old.status).toBe('COMPLETED');
      const oldNote = await k.owner.consultation.findFirstOrThrow({
        where: { visitId: c.visitId },
      });
      expect(oldNote.diagnosis).toBe('Suspected osteoarthritis');
    });

    it('a scan ordered on the review visit is billed at the reception through the Investigations bill', async () => {
      const c = await reportedConsultation();
      const raised = await raise('reception', { patientId: c.patientId });
      const id = raised.body.visitId as string;
      expect((await k.post(k.A, 'doc', `/opd/visits/${id}/start`)).status).toBe(200);
      await finishConsultation(id, 'doc', [k.A.items.usg!, k.A.items.labA!]);
      const list = await k.get(k.A, 'reception', `/opd/visits/${id}/investigations`);
      const billed = await k.post(k.A, 'reception', `/radiology/investigations/${id}/bills`, {
        orderIds: list.body.orders.map((o: Loose) => o.id),
        idempotencyKey: k.uniq('KEY-RVC'),
      });
      expect(billed.status).toBe(201);
      expect(billed.body.scans).toHaveLength(1);
      expect((await k.post(k.A, 'doc', `/opd/visits/${id}/complete`)).status).toBe(200);
    });

    it('a Report review visit cannot take a consultation bill (the visit is never awaiting payment)', async () => {
      const c = await reportedConsultation();
      const raised = await raise('reception', { patientId: c.patientId });
      await expect(
        k.owner.bill.create({
          data: {
            tenantId: k.A.tenant,
            branchId: k.A.main,
            visitId: raised.body.visitId,
            billType: 'CONSULTATION',
            billNumber: k.uniq('BILL-RV'),
            subtotalPaise: 100,
            totalPaise: 100,
            idempotencyKey: k.uniq('bk'),
            createdBy: k.A.users.reception!,
          },
        }),
      ).rejects.toThrow(/consultation bill can only be created for a visit awaiting payment/);
    });
  });

  describe('the prescription of a review visit reaches the Pharmacy like a normal visit', () => {
    it('the pharmacist sees both in the inbox and opens them; the review one simply has no token', async () => {
      const pharmacy = await k.owner.module.upsert({
        where: { code: 'PHARMACY' },
        create: { code: 'PHARMACY', name: 'Pharmacy' },
        update: { isActive: true },
      });
      await k.owner.hospitalModuleSubscription.create({
        data: { tenantId: k.A.tenant, moduleId: pharmacy.id },
      });
      await k.owner.branchModule.create({
        data: {
          tenantId: k.A.tenant,
          branchId: k.A.main,
          moduleId: pharmacy.id,
          enabledByIndigo: true,
        },
      });
      await k.addUser(k.A, 'pharmacist', [
        'pharmacy.inbox.read',
        'pharmacy.prescriptions.print',
        'pharmacy.dispense.write',
      ]);

      // a normal visit with a prescription
      const normal = await k.consulting(k.A);
      await finishConsultation(normal.id);
      expect((await k.post(k.A, 'doc', `/opd/visits/${normal.id}/complete`)).status).toBe(200);
      // a review visit with a prescription
      const c = await reportedConsultation();
      const raised = await raise('reception', { patientId: c.patientId });
      const id = raised.body.visitId as string;
      expect((await k.post(k.A, 'doc', `/opd/visits/${id}/start`)).status).toBe(200);
      await finishConsultation(id);
      expect((await k.post(k.A, 'doc', `/opd/visits/${id}/complete`)).status).toBe(200);

      const inbox = await k.get(k.A, 'pharmacist', '/pharmacy/prescriptions?pageSize=100');
      expect(inbox.status).toBe(200);
      const find = (visitId: string) =>
        inbox.body.items.find((i: Loose) => i.visitId === visitId) as Loose;
      const normalRow = find(normal.id);
      const reviewRow = find(id);
      expect(normalRow).toBeDefined();
      expect(reviewRow).toBeDefined();
      // the same shape; only the token differs
      expect(Object.keys(reviewRow).sort()).toEqual(Object.keys(normalRow).sort());
      expect(reviewRow.token).toBeNull();
      expect(normalRow.token).not.toBeNull();
      for (const row of [normalRow, reviewRow]) {
        const detail = await k.get(
          k.A,
          'pharmacist',
          `/pharmacy/prescriptions/${row.consultationId}`,
        );
        expect([row.consultationId, detail.status]).toEqual([row.consultationId, 200]);
        expect(detail.body.items?.length ?? detail.body.lines?.length ?? 1).toBeGreaterThan(0);
        const print = await k.get(
          k.A,
          'pharmacist',
          `/pharmacy/prescriptions/${row.consultationId}/print-data`,
        );
        expect([row.consultationId, print.status]).toEqual([row.consultationId, 200]);
      }
    });
  });

  describe('it is not a new patient, a visit count, a doctor fee or revenue', () => {
    it('the daily collection counts no visit and takes no money for it; a follow-up still points at the real consultation', async () => {
      await k.addUser(k.A, 'reporter', ['opd.reports.read']);
      const c = await reportedConsultation();
      const visit = await k.owner.opdVisit.findUniqueOrThrow({ where: { id: c.visitId } });
      const date = visit.visitDate.toISOString().slice(0, 10);
      const report = async () =>
        (await k.get(k.A, 'reporter', `/opd/reports/daily-collection?date=${date}`)).body;
      const before = await report();

      const raised = await raise('reception', { patientId: c.patientId });
      const id = raised.body.visitId as string;
      expect((await k.post(k.A, 'doc', `/opd/visits/${id}/start`)).status).toBe(200);
      await finishConsultation(id);
      expect((await k.post(k.A, 'doc', `/opd/visits/${id}/complete`)).status).toBe(200);

      const after = await report();
      expect(after.counts.visits).toBe(before.counts.visits);
      expect(after.counts.bills).toBe(before.counts.bills);
      expect(JSON.stringify(after.byDoctor)).toBe(JSON.stringify(before.byDoctor));
      expect(JSON.stringify(after.byPaymentMode)).toBe(JSON.stringify(before.byPaymentMode));
      // the review visit has no bill at all
      expect(await k.owner.bill.count({ where: { visitId: id } })).toBe(0);
      // the patient is not a new registration: no patient row was made
      expect(await k.owner.patient.count({ where: { id: c.patientId } })).toBe(1);

      // a follow-up links to the consultation, never to the review visit
      const followUp = await k.post(k.A, 'recv', '/opd/visits', {
        patientId: c.patientId,
        doctorProfileId: k.A.doctorProfile,
        visitType: 'FOLLOW_UP',
        idempotencyKey: k.uniq('KEY-RVF'),
      });
      expect([200, 201]).toContain(followUp.status);
      const made = await k.owner.opdVisit.findUniqueOrThrow({ where: { id: followUp.body.id } });
      expect(made.previousVisitId).toBe(c.visitId);
    });
  });

  describe('the loosened database checks still bind every other visit type', () => {
    const sql = async (text: string, ...params: unknown[]) => {
      try {
        await k.owner.$executeRawUnsafe(text, ...params);
        return null;
      } catch (error) {
        return String((error as Error).message);
      }
    };

    it('only the token check names the new type; the queued and started checks name neither new type', async () => {
      const defs = await k.owner.$queryRawUnsafe<Array<{ conname: string; def: string }>>(
        `SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint
          WHERE conrelid = 'opd_visits'::regclass AND conname IN
            ('opd_visits_status_token_chk','opd_visits_status_queued_chk','opd_visits_started_chk')`,
      );
      const byName = Object.fromEntries(defs.map((d) => [d.conname, d.def]));
      expect(byName['opd_visits_status_token_chk']).toMatch(/REPORT_REVIEW/);
      expect(byName['opd_visits_status_token_chk']).toMatch(/SCAN_ORDER/);
      expect(byName['opd_visits_status_queued_chk']).not.toMatch(/REPORT_REVIEW/);
      expect(byName['opd_visits_started_chk']).not.toMatch(/REPORT_REVIEW/);
    });

    it('a NEW or FOLLOW_UP visit still has to start AWAITING_PAYMENT, and still needs a paid bill to join the queue', async () => {
      const patientId = await k.newPatient(k.A);
      for (const type of ['NEW', 'FOLLOW_UP']) {
        const waiting = await sql(
          `INSERT INTO opd_visits (id, tenant_id, branch_id, patient_id, doctor_profile_id, visit_type, visit_date, status,
                                   token_no, token_date, queued_at, created_by, updated_at)
           VALUES ('${k.uniq('v')}', '${k.A.tenant}', '${k.A.main}', '${patientId}', '${k.A.doctorProfile}', '${type}',
                   current_date, 'WAITING', 7, current_date, now(), '${k.A.staff}', now())`,
        );
        expect([type, waiting]).toEqual([
          type,
          expect.stringMatching(/starts as AWAITING_PAYMENT/),
        ]);
      }
      // the queue gate: a NEW visit awaiting payment cannot move to WAITING without a paid consultation bill
      const id = k.uniq('v');
      expect(
        await sql(
          `INSERT INTO opd_visits (id, tenant_id, branch_id, patient_id, doctor_profile_id, visit_type, visit_date, status, created_by, updated_at)
           VALUES ('${id}', '${k.A.tenant}', '${k.A.main}', '${patientId}', '${k.A.doctorProfile}', 'NEW', current_date, 'AWAITING_PAYMENT', '${k.A.staff}', now())`,
        ),
      ).toBeNull();
      expect(
        await sql(
          `UPDATE opd_visits SET status='WAITING', token_no=9001, token_date=current_date, queued_at=now() WHERE id='${id}'`,
        ),
      ).toMatch(/cannot join the queue before its consultation bill is paid/);
    });

    it('a REPORT_REVIEW row is refused unless it is whole: no token, linked to a completed consultation of the same doctor with a reported scan, written waiting', async () => {
      const c = await reportedConsultation();
      const ordering = await k.owner.opdVisit.findUniqueOrThrow({ where: { id: c.visitId } });
      const insert = (over: Record<string, string>) => {
        const v: Record<string, string> = {
          id: `'${k.uniq('rv')}'`,
          tenant_id: `'${k.A.tenant}'`,
          branch_id: `'${k.A.main}'`,
          patient_id: `'${c.patientId}'`,
          doctor_profile_id: `'${k.A.doctorProfile}'`,
          visit_type: `'REPORT_REVIEW'`,
          visit_date: 'current_date',
          status: `'WAITING'`,
          queued_at: 'now()',
          previous_visit_id: `'${ordering.id}'`,
          created_by: `'${k.A.staff}'`,
          updated_at: 'now()',
          ...over,
        };
        return sql(
          `INSERT INTO opd_visits (${Object.keys(v).join(',')}) VALUES (${Object.values(v).join(',')})`,
        );
      };
      // a token on a review visit
      expect(await insert({ token_no: '5', token_date: 'current_date' })).toMatch(
        /opd_visits_report_review_chk/,
      );
      // not waiting
      expect(await insert({ status: `'AWAITING_PAYMENT'`, queued_at: 'NULL' })).not.toBeNull();
      expect(await insert({ status: `'COMPLETED'` })).not.toBeNull();
      // no earlier visit
      expect(await insert({ previous_visit_id: 'NULL' })).toMatch(
        /report review follows a completed consultation|opd_visits_report_review_chk/,
      );
      // an earlier visit of another patient
      const stranger = await k.newPatient(k.A);
      expect(await insert({ patient_id: `'${stranger}'` })).toMatch(
        /follows a completed consultation of the same patient/,
      );
      // an earlier visit that is a review visit itself, or a visit with no reported scan
      const plain = await k.consulting(k.A);
      await finishConsultation(plain.id);
      await k.post(k.A, 'doc', `/opd/visits/${plain.id}/complete`);
      const plainRow = await k.owner.opdVisit.findUniqueOrThrow({ where: { id: plain.id } });
      expect(
        await insert({
          patient_id: `'${plainRow.patientId}'`,
          previous_visit_id: `'${plain.id}'`,
        }),
      ).toMatch(/needs a reported scan of the earlier visit/);
      // a doctor who is not the doctor of the earlier visit
      expect(await insert({ doctor_profile_id: `'${await otherDoctor()}'` })).toMatch(
        /same patient, doctor and branch/,
      );
    });

    async function otherDoctor(): Promise<string> {
      const profile = await k.owner.doctorProfile.findFirstOrThrow({
        where: { tenantId: k.A.tenant, NOT: { id: k.A.doctorProfile } },
      });
      return profile.id;
    }
  });
});
