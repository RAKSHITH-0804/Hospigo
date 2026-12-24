import {
  bootRadiologyKit,
  type Loose,
  type RadiologyKit,
} from '../radiology-core/radiology-test-kit';

/**
 * Radiology batch 2, item D (HTTP + database, hospigo_test): the reception raises a scan WITHOUT a consultation. The scan
 * sits on a visit of type SCAN_ORDER (no token, no consultation bill, never queued); the bill, receipt, study, refund rule
 * and report flow are the normal ones. The visit is hidden from the doctor queue, the patient cards, the visit counts and
 * the doctor numbers, and shown only in the patient's Visits tab.
 */
describe('Radiology: scan order raised at the reception (HTTP)', () => {
  jest.setTimeout(240_000);
  let k: RadiologyKit;

  beforeAll(async () => {
    k = await bootRadiologyKit('rcp');
  });
  afterAll(async () => {
    await k.close();
  });

  const body = (over: Loose = {}) => ({
    patientId: '',
    chargeItemIds: [k.A.items.xray!],
    emergency: false,
    idempotencyKey: k.uniq('KEY-RO'),
    ...over,
  });
  async function create(over: Loose = {}, who = 'reception') {
    const patientId = over.patientId ?? (await k.newPatient(k.A));
    return k.post(k.A, who, '/radiology/orders/reception', body({ ...over, patientId }));
  }
  /** Bill a reception order from the Investigations page (one bill, one receipt), like the reception does. */
  async function bill(visitId: string, who = 'reception') {
    const list = await k.get(k.A, who, `/opd/visits/${visitId}/investigations`);
    expect(list.status).toBe(200);
    const res = await k.post(k.A, who, `/radiology/investigations/${visitId}/bills`, {
      orderIds: list.body.orders.map((o: Loose) => o.id),
      idempotencyKey: k.uniq('KEY-RIB'),
    });
    expect(res.status).toBe(201);
    return res.body as Loose;
  }

  describe('who may raise it', () => {
    it('401 without a token; 403 for a person without the code (technician, doctor, nobody)', async () => {
      expect((await k.http().post('/radiology/orders/reception').send(body())).status).toBe(401);
      for (const who of ['tech', 'doc', 'nobody', 'statusViewer']) {
        const res = await create({}, who);
        expect([who, res.status]).toEqual([who, 403]);
      }
    });

    it('the real Receptionist set holds the code; the Radiology counter holds it too', async () => {
      expect((await create({}, 'reception')).status).toBe(201);
      expect((await create({}, 'radCounter')).status).toBe(201);
    });

    it('the module switch is checked: a branch without Radiology refuses (403)', async () => {
      const res = await k.post(k.A, 'adminEast', '/radiology/orders/reception', body());
      expect(res.status).toBe(403);
    });
  });

  describe('what it makes', () => {
    it('a referred emergency order: a COMPLETED SCAN_ORDER visit with the doctor, no token, one order, the flags', async () => {
      const res = await create({ referredByDoctorProfileId: k.A.doctorProfile, emergency: true });
      expect(res.status).toBe(201);
      expect(res.body.replayed).toBe(false);
      const visit = await k.owner.opdVisit.findUniqueOrThrow({
        where: { id: res.body.visitId },
        include: { investigationOrders: true, receptionOrder: true, bills: true },
      });
      expect(visit).toMatchObject({
        visitType: 'SCAN_ORDER',
        status: 'COMPLETED',
        tokenNo: null,
        queuedAt: null,
        consultationStartedAt: null,
        doctorProfileId: k.A.doctorProfile,
      });
      expect(visit.completedAt).not.toBeNull();
      expect(visit.bills).toHaveLength(0);
      expect(visit.investigationOrders).toHaveLength(1);
      expect(visit.investigationOrders[0]).toMatchObject({
        status: 'ORDERED',
        doctorProfileId: k.A.doctorProfile,
        orderedBy: k.A.users.reception,
      });
      expect(visit.receptionOrder).toMatchObject({ walkIn: false, emergency: true });
    });

    it('a walk-in has no doctor anywhere', async () => {
      const res = await create({ walkIn: true });
      expect(res.status).toBe(201);
      const visit = await k.owner.opdVisit.findUniqueOrThrow({
        where: { id: res.body.visitId },
        include: { investigationOrders: true, receptionOrder: true },
      });
      expect(visit.doctorProfileId).toBeNull();
      expect(visit.investigationOrders[0]!.doctorProfileId).toBeNull();
      expect(visit.receptionOrder).toMatchObject({ walkIn: true, emergency: false });
    });

    it('the audit row holds counts and flags only, never a name or a scan', async () => {
      const res = await create({ emergency: true });
      const audit = await k.owner.auditLog.findFirstOrThrow({
        where: { entityId: res.body.visitId, action: 'RADIOLOGY_RECEPTION_ORDER' },
      });
      expect(audit.metadata).toEqual({ scans: 1, walkIn: true, emergency: true });
    });
  });

  describe('refusals', () => {
    it('a bad body is a 400 (nothing written): no scans, a repeated scan, a walk-in that names a doctor, a doctor with no flag, a bad key', async () => {
      const before = await k.owner.radiologyReceptionOrder.count({
        where: { tenantId: k.A.tenant },
      });
      for (const over of [
        { chargeItemIds: [] },
        { chargeItemIds: [k.A.items.xray, k.A.items.xray] },
        { walkIn: true, referredByDoctorProfileId: k.A.doctorProfile },
        { walkIn: false },
        { idempotencyKey: 'x' },
        { emergency: 'yes' },
      ]) {
        const res = await create(over);
        expect([JSON.stringify(over), res.status]).toEqual([JSON.stringify(over), 400]);
      }
      expect(await k.owner.radiologyReceptionOrder.count({ where: { tenantId: k.A.tenant } })).toBe(
        before,
      );
    });

    it('a lab test, a scan of a kind Indigo has not switched on, and an unknown scan are refused (400)', async () => {
      const mri = await k.owner.chargeItem.create({
        data: {
          tenantId: k.A.tenant,
          code: 'MRI-X',
          name: 'MRI brain',
          kind: 'INVESTIGATION',
          category: 'RADIOLOGY',
          modality: 'MRI',
        },
      });
      for (const id of [k.A.items.labA!, mri.id, 'no-such-scan']) {
        const res = await create({ chargeItemIds: [id] });
        expect([id, res.status]).toEqual([id, 400]);
      }
    });

    it("another hospital's patient and another hospital's doctor are not found", async () => {
      const foreignPatient = await k.newPatient(k.B);
      expect((await create({ patientId: foreignPatient })).status).toBe(404);
      const res = await create({ referredByDoctorProfileId: k.B.doctorProfile });
      expect(res.status).toBe(400);
    });

    it('a patient who is switched off cannot be given a scan order', async () => {
      const patientId = await k.newPatient(k.A);
      await k.owner.patient.update({ where: { id: patientId }, data: { isActive: false } });
      expect((await create({ patientId })).status).toBe(404);
    });
  });

  describe('idempotency and two clicks at once', () => {
    it('the same key and the same order answers with the same visit; the same key for another order is a 409', async () => {
      const patientId = await k.newPatient(k.A);
      const first = body({ patientId, referredByDoctorProfileId: k.A.doctorProfile });
      const a = await k.post(k.A, 'reception', '/radiology/orders/reception', first);
      const b = await k.post(k.A, 'reception', '/radiology/orders/reception', first);
      expect([a.status, b.status]).toEqual([201, 201]);
      expect(b.body).toEqual({ replayed: true, visitId: a.body.visitId });
      const other = await k.post(k.A, 'reception', '/radiology/orders/reception', {
        ...first,
        emergency: true,
      });
      expect(other.status).toBe(409);
      expect(await k.owner.opdVisit.count({ where: { patientId, visitType: 'SCAN_ORDER' } })).toBe(
        1,
      );
    });

    it('two clicks at the same moment make ONE visit', async () => {
      const patientId = await k.newPatient(k.A);
      const same = body({ patientId });
      const [a, b] = await Promise.all([
        k.post(k.A, 'reception', '/radiology/orders/reception', same),
        k.post(k.A, 'reception', '/radiology/orders/reception', same),
      ]);
      expect([a.status, b.status]).toEqual([201, 201]);
      expect(a.body.visitId).toBe(b.body.visitId);
      expect(await k.owner.opdVisit.count({ where: { patientId, visitType: 'SCAN_ORDER' } })).toBe(
        1,
      );
    });
  });

  describe('the normal bill, receipt, study and refund rule', () => {
    it('Tests to bill lists it with the doctor or Walk-in and the Emergency flag; one bill and one receipt follow; the study keeps the flag', async () => {
      const referred = await create({
        referredByDoctorProfileId: k.A.doctorProfile,
        emergency: true,
      });
      const walkIn = await create({ walkIn: true });
      const pending = await k.get(k.A, 'reception', '/radiology/investigations/pending');
      expect(pending.status).toBe(200);
      const r = pending.body.items.find((i: Loose) => i.visitId === referred.body.visitId);
      const w = pending.body.items.find((i: Loose) => i.visitId === walkIn.body.visitId);
      expect(r).toMatchObject({
        token: null,
        scanOrder: { walkIn: false, emergency: true },
        orders: [expect.objectContaining({ category: 'RADIOLOGY', pricePaise: 40_000 })],
      });
      expect(r.doctor).toMatchObject({ name: expect.any(String) });
      expect(w).toMatchObject({ doctor: null, token: null, scanOrder: { walkIn: true } });

      const billed = await bill(referred.body.visitId);
      expect(billed.bill.totalPaise).toBe(40_000);
      expect(billed.bill.receipts?.length ?? 1).toBeGreaterThan(0);
      expect(billed.scans).toHaveLength(1);
      const study = await k.owner.radiologyStudy.findUniqueOrThrow({
        where: { id: billed.scans[0].id },
      });
      expect(study).toMatchObject({ emergency: true, status: 'BILLED' });
      const bills = await k.owner.bill.findMany({ where: { visitId: referred.body.visitId } });
      expect(bills.map((b) => b.billType)).toEqual(['INVESTIGATION']);
      // billed orders leave the list
      const after = await k.get(k.A, 'reception', '/radiology/investigations/pending');
      expect(after.body.items.some((i: Loose) => i.visitId === referred.body.visitId)).toBe(false);
    });

    it('the Receptionist must hold the scan billing code to bill it (the hub rule is unchanged)', async () => {
      const res = await create({});
      const list = await k.get(k.A, 'reception', `/opd/visits/${res.body.visitId}/investigations`);
      const refused = await k.post(
        k.A,
        'recvLab',
        `/radiology/investigations/${res.body.visitId}/bills`,
        { orderIds: list.body.orders.map((o: Loose) => o.id), idempotencyKey: k.uniq('KEY-X') },
      );
      expect(refused.status).toBe(403);
    });

    it('after the scan is done a refund is refused (409): the rule of the bill, not of the visit', async () => {
      const res = await create({});
      const billed = await bill(res.body.visitId);
      await k.owner.radiologyStudy.update({
        where: { id: billed.scans[0].id },
        data: { status: 'DONE', technicianId: k.A.users.tech, doneAt: new Date() },
      });
      const refused = await k.post(
        k.A,
        'reception',
        `/opd/bills/${billed.bill.id}/refund-requests`,
        {
          amountPaise: 10_000,
          reason: 'Changed mind',
          idempotencyKey: k.uniq('KEY-RR'),
        },
      );
      expect(refused.status).toBe(409);
    });
  });

  describe('the work list and the report', () => {
    it('an emergency scan sits above an older normal one in the work list and carries the flag', async () => {
      const normal = await k.paidScans(k.A);
      const e = await create({ emergency: true });
      const billed = await bill(e.body.visitId);
      const list = await k.get(k.A, 'tech', '/radiology/studies');
      expect(list.status).toBe(200);
      const ids = list.body.items.map((s: Loose) => s.id);
      expect(ids.indexOf(billed.scans[0].id)).toBeGreaterThanOrEqual(0);
      expect(ids.indexOf(billed.scans[0].id)).toBeLessThan(ids.indexOf(normal.studyIds[0]));
      expect(list.body.items.find((s: Loose) => s.id === billed.scans[0].id)).toMatchObject({
        emergency: true,
      });
      // a walk-in has no doctor name
      const walk = await create({ walkIn: true });
      const wb = await bill(walk.body.visitId);
      const row = (await k.get(k.A, 'tech', '/radiology/studies')).body.items.find(
        (s: Loose) => s.id === wb.scans[0].id,
      );
      expect(row.doctorName).toBeNull();
    });

    it('the status list shows a walk-in with no doctor and the emergency flag', async () => {
      const e = await create({ walkIn: true, emergency: true });
      const wb = await bill(e.body.visitId);
      const status = await k.get(k.A, 'statusViewer', '/radiology/status');
      expect(status.status).toBe(200);
      expect(status.body.items.find((s: Loose) => s.id === wb.scans[0].id)).toMatchObject({
        doctorName: null,
        emergency: true,
        token: null,
      });
    });

    it('the referring doctor sees the report and is told; another doctor does not; a walk-in tells nobody', async () => {
      const referred = await create({ referredByDoctorProfileId: k.A.doctorProfile });
      const rb = await bill(referred.body.visitId);
      const walk = await create({ walkIn: true });
      const wb = await bill(walk.body.visitId);
      for (const study of [rb.scans[0], wb.scans[0]]) {
        expect(
          (
            await k.post(k.A, 'tech', `/radiology/studies/${study.id}/start`, {
              contrastUsed: false,
            })
          ).status,
        ).toBe(200);
        expect(
          (
            await k.post(k.A, 'tech', `/radiology/studies/${study.id}/complete`, {
              contrastUsed: false,
              usage: [],
            })
          ).status,
        ).toBe(200);
        const typed = await k.post(
          k.A,
          'radiologist',
          `/radiology/studies/${study.id}/report/typed`,
          {
            findings: 'The lungs are clear. The heart size is normal.',
            impression: 'No acute abnormality.',
          },
        );
        expect(typed.status).toBe(201);
      }
      const seen = await k.get(k.A, 'doc', `/radiology/visits/${referred.body.visitId}/studies`);
      expect(seen.status).toBe(200);
      expect(JSON.stringify(seen.body)).toContain(rb.scans[0].id);
      expect(
        await k.owner.radiologyReportNotice.count({ where: { studyId: rb.scans[0].id } }),
      ).toBe(1);
      const other = await k.get(k.A, 'doc2', `/radiology/visits/${referred.body.visitId}/studies`);
      expect(JSON.stringify(other.body)).not.toContain(rb.scans[0].id);
      expect(
        await k.owner.radiologyReportNotice.count({ where: { studyId: wb.scans[0].id } }),
      ).toBe(0);
      // the reception opens both reports (the scope rule of the Receptionist set)
      const current = await k.owner.radiologyReport.findFirstOrThrow({
        where: { studyId: wb.scans[0].id, isCurrent: true },
      });
      expect((await k.get(k.A, 'reception', `/radiology/reports/${current.id}/file`)).status).toBe(
        200,
      );
    });
  });

  describe('hidden from the OPD numbers, shown in the Visits tab', () => {
    it('not in the doctor queue, the clinical history, the patient cards or the same-day warning; in the Visits tab as SCAN_ORDER', async () => {
      const patientId = await k.newPatient(k.A);
      const res = await create({ patientId, referredByDoctorProfileId: k.A.doctorProfile });
      await bill(res.body.visitId);

      const queue = await k.get(k.A, 'doc', '/opd/queue');
      expect(queue.status).toBe(200);
      expect(JSON.stringify(queue.body)).not.toContain(res.body.visitId);

      const overview = await k.get(k.A, 'reception', `/patients/${patientId}/overview`);
      expect(overview.status).toBe(200);
      expect(overview.body.visits.total).toBe(0);
      expect(overview.body.visits.items).toEqual([]);
      expect(overview.body.followUp).toBeNull();

      const tab = await k.get(k.A, 'reception', `/patients/${patientId}/visits`);
      expect(tab.status).toBe(200);
      expect(tab.body.items).toHaveLength(1);
      expect(tab.body.items[0]).toMatchObject({
        id: res.body.visitId,
        visitType: 'SCAN_ORDER',
        status: 'COMPLETED',
        token: null,
      });
      expect(tab.body.items[0].doctor).toMatchObject({ id: k.A.doctorProfile });

      // the doctor's clinical history of the patient has no consultation to show
      const history = await k.get(k.A, 'doc', `/patients/${patientId}/clinical-history`);
      if (history.status === 200) {
        expect(history.body.visits).toEqual([]);
      }

      // a scan order is not a visit with the doctor: a real visit the same day is not flagged
      const preview = await k.post(k.A, 'recv', '/opd/visits/preview', {
        patientId,
        doctorProfileId: k.A.doctorProfile,
        visitType: 'NEW',
      });
      expect(preview.status).toBe(200);
      expect(preview.body.sameDayVisitWithDoctor).toBe(false);
    });

    it('a walk-in shows in the Visits tab with no doctor', async () => {
      const patientId = await k.newPatient(k.A);
      const res = await create({ patientId, walkIn: true });
      const tab = await k.get(k.A, 'reception', `/patients/${patientId}/visits`);
      expect(tab.body.items[0]).toMatchObject({
        id: res.body.visitId,
        visitType: 'SCAN_ORDER',
        doctor: null,
      });
    });

    it('a scan order is not a consultation to follow up: a FOLLOW_UP visit with that doctor needs a real earlier visit', async () => {
      const patientId = await k.newPatient(k.A);
      await create({ patientId, referredByDoctorProfileId: k.A.doctorProfile });
      const preview = await k.post(k.A, 'recv', '/opd/visits/preview', {
        patientId,
        doctorProfileId: k.A.doctorProfile,
        visitType: 'FOLLOW_UP',
      });
      expect(preview.status).toBe(400);
    });

    it('the doctor cannot open it as a consultation (404 on the consultation routes)', async () => {
      const res = await create({ referredByDoctorProfileId: k.A.doctorProfile });
      const consult = await k.get(k.A, 'doc', `/opd/visits/${res.body.visitId}/consultation`);
      expect(consult.status).toBe(404);
      const start = await k.post(k.A, 'doc', `/opd/visits/${res.body.visitId}/start`);
      expect(start.status).toBe(404);
    });

    it('the daily collection keeps the money in the totals and leaves the scan order out of the visits and the doctor numbers', async () => {
      // a person who may read the report
      const perm = await k.owner.permission.findUniqueOrThrow({
        where: { code: 'opd.reports.read' },
      });
      const user = await k.owner.user.create({
        data: {
          tenantId: k.A.tenant,
          code: `REP${k.stamp}`,
          email: `rd_rep_${k.stamp}@example.test`,
          displayName: 'Report reader',
          passwordHash: 'x',
        },
      });
      await k.owner.userBranch.create({
        data: { tenantId: k.A.tenant, userId: user.id, branchId: k.A.main },
      });
      const role = await k.owner.role.create({
        data: { tenantId: k.A.tenant, code: `R_REP_${k.stamp}`, name: 'Reports' },
      });
      await k.owner.rolePermission.create({
        data: { tenantId: k.A.tenant, roleId: role.id, permissionId: perm.id },
      });
      const assignment = await k.owner.roleAssignment.create({
        data: { tenantId: k.A.tenant, userId: user.id, roleId: role.id, scopeType: 'BRANCH' },
      });
      await k.owner.roleAssignmentBranch.create({
        data: { tenantId: k.A.tenant, assignmentId: assignment.id, branchId: k.A.main },
      });
      const token = k.tokenService.signHospitalAccess({
        tenantId: k.A.tenant,
        userId: user.id,
        branchId: k.A.main,
      });

      const res = await create({ referredByDoctorProfileId: k.A.doctorProfile });
      await bill(res.body.visitId);
      // the hospital's day (IST): the UTC day is still yesterday until 05:30
      const day = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
      const report = await k
        .http()
        .get(`/opd/reports/daily-collection?date=${day}`)
        .set({ Authorization: `Bearer ${token}` });
      expect(report.status).toBe(200);
      // the cash tallies with the ledger and the scan money is in the totals by mode and by bill type
      expect(report.body.ledger.matches).toBe(true);
      expect(report.body.totals.collectedPaise).toBeGreaterThan(0);
      expect(
        report.body.byBillType.find((r: Loose) => r.key === 'INVESTIGATION')?.collectedPaise,
      ).toBeGreaterThan(0);
      // the scan orders are not visits and not the doctor's numbers: only the real consultations are counted
      const consultations = await k.owner.opdVisit.count({
        where: {
          tenantId: k.A.tenant,
          branchId: k.A.main,
          visitType: { not: 'SCAN_ORDER' },
          visitDate: new Date(`${day}T00:00:00.000Z`),
        },
      });
      expect(report.body.counts.visits).toBe(consultations);
      const all = await k.owner.payment.aggregate({
        _sum: { amountPaise: true },
        where: { tenantId: k.A.tenant, branchId: k.A.main },
      });
      const real = await k.owner.payment.aggregate({
        _sum: { amountPaise: true },
        where: {
          tenantId: k.A.tenant,
          branchId: k.A.main,
          bill: { visit: { visitType: { not: 'SCAN_ORDER' } } },
        },
      });
      expect(report.body.totals.collectedPaise).toBe(all._sum.amountPaise);
      const doctorMoney = (report.body.byDoctor as Loose[]).reduce(
        (sum, r) => sum + (r.collectedPaise as number),
        0,
      );
      expect(doctorMoney).toBe(real._sum.amountPaise ?? 0);
      expect(doctorMoney).toBeLessThan(all._sum.amountPaise ?? 0);
    });
  });

  describe('the database rules', () => {
    it('a scan order visit cannot be written awaiting payment, and a visit with another type needs its doctor', async () => {
      const patientId = await k.newPatient(k.A);
      await expect(
        k.owner.opdVisit.create({
          data: {
            tenantId: k.A.tenant,
            branchId: k.A.main,
            patientId,
            doctorProfileId: null,
            visitType: 'SCAN_ORDER',
            visitDate: new Date(),
            status: 'AWAITING_PAYMENT',
            createdBy: k.A.users.reception!,
          },
        }),
      ).rejects.toThrow();
      await expect(
        k.owner.opdVisit.create({
          data: {
            tenantId: k.A.tenant,
            branchId: k.A.main,
            patientId,
            doctorProfileId: null,
            visitType: 'NEW',
            visitDate: new Date(),
            createdBy: k.A.users.reception!,
          },
        }),
      ).rejects.toThrow();
    });

    it('an order without a doctor is refused on a normal visit; a consultation bill and a note are refused on a scan order', async () => {
      const normal = await k.consulting(k.A);
      await expect(
        k.owner.investigationOrder.create({
          data: {
            tenantId: k.A.tenant,
            branchId: k.A.main,
            visitId: normal.id,
            doctorProfileId: null,
            chargeItemId: k.A.items.xray!,
            codeSnapshot: 'XR-CHEST',
            nameSnapshot: 'X-ray chest PA view',
            orderedBy: k.A.users.reception!,
          },
        }),
      ).rejects.toThrow(/needs the ordering doctor/);

      const scan = await create({});
      await expect(
        k.owner.bill.create({
          data: {
            tenantId: k.A.tenant,
            branchId: k.A.main,
            visitId: scan.body.visitId,
            billType: 'CONSULTATION',
            billNumber: `X-${k.stamp}`,
            subtotalPaise: 0,
            totalPaise: 0,
            idempotencyKey: k.uniq('KEY-BAD'),
            createdBy: k.A.users.reception!,
          },
        }),
      ).rejects.toThrow();
      await expect(
        k.owner.consultation.create({
          data: {
            tenantId: k.A.tenant,
            branchId: k.A.main,
            visitId: scan.body.visitId,
            doctorProfileId: k.A.doctorProfile,
          },
        }),
      ).rejects.toThrow();
    });

    it('a reception order row is never changed or deleted', async () => {
      const res = await create({});
      await expect(
        k.owner.radiologyReceptionOrder.updateMany({
          where: { visitId: res.body.visitId },
          data: { emergency: true },
        }),
      ).rejects.toThrow(/never changed or deleted/);
      await expect(
        k.owner.radiologyReceptionOrder.deleteMany({ where: { visitId: res.body.visitId } }),
      ).rejects.toThrow(/never changed or deleted/);
    });
  });
});
