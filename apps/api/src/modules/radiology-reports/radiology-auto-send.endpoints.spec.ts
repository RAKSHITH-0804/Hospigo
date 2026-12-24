import { MESSAGE_PROVIDER, type MessageProvider } from '../messaging/message.provider';
import { bootRadiologyKit, type RadiologyKit } from '../radiology-core/radiology-test-kit';
import { makePdf } from './report-fixtures';

/**
 * Radiology fixes, group (b) (HTTP, hospigo_test): what happens when a report is saved. The ordering doctor gets a "New scan
 * report" notice; and when the hospital's setting "Send reports automatically" is on (it is, by default) the patient is
 * messaged at once, only on the registered phone, with the double-send guard and no phone number kept. The report is saved
 * whatever happens to the message.
 */
describe('Radiology: automatic send, the doctor notice and the setting (HTTP)', () => {
  jest.setTimeout(240_000);
  let k: RadiologyKit;
  let provider: MessageProvider;

  beforeAll(async () => {
    k = await bootRadiologyKit('aut');
    provider = k.app.get<MessageProvider>(MESSAGE_PROVIDER);
  });
  afterAll(async () => {
    await k.close();
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  async function setSetting(tenantId: string, autoSend: boolean) {
    await k.owner.radiologySetting.upsert({
      where: { tenantId },
      create: { tenantId, autoSend },
      update: { autoSend },
    });
  }

  /** A done scan whose patient has this phone (null: none). */
  async function doneStudy(phone: string | null = '98450 12345', h: typeof k.A = k.A) {
    const p = await k.paidScans(h);
    const studyId = p.studyIds[0]!;
    expect((await k.post(h, 'tech', `/radiology/studies/${studyId}/complete`, {})).status).toBe(
      200,
    );
    const study = await k.owner.radiologyStudy.findUniqueOrThrow({ where: { id: studyId } });
    await k.owner.patient.update({ where: { id: study.patientId }, data: { phone } });
    return { studyId, visitId: p.visitId };
  }
  const uploadPdf = (who: string, studyId: string) =>
    k
      .http()
      .post(`/radiology/studies/${studyId}/report`)
      .set(k.as(k.A, who))
      .attach('file', makePdf({ text: 'findings' }), {
        filename: 'report.pdf',
        contentType: 'application/pdf',
      });
  const typed = (who: string, studyId: string) =>
    k.post(k.A, who, `/radiology/studies/${studyId}/report/typed`, {
      findings: 'Clear lungs.',
      impression: 'Normal.',
    });
  const shares = (studyId: string) =>
    k.owner.radiologyReportShare.findMany({ where: { studyId }, orderBy: { createdAt: 'asc' } });

  describe('the setting before anyone changed it (hospital B has no row yet)', () => {
    it('is on by default, and two admins saving at the same moment make exactly one row', async () => {
      expect(await k.owner.radiologySetting.count({ where: { tenantId: k.B.tenant } })).toBe(0);
      expect((await k.get(k.B, 'admin', '/radiology/settings')).body).toMatchObject({
        autoSend: true,
      });
      const both = await Promise.all([
        k.put(k.B, 'admin', '/radiology/settings', { autoSend: false }),
        k.put(k.B, 'adminAll', '/radiology/settings', { autoSend: false }),
      ]);
      expect(both.map((x) => x.status)).toEqual([200, 200]);
      expect(await k.owner.radiologySetting.count({ where: { tenantId: k.B.tenant } })).toBe(1);
      expect((await k.get(k.B, 'admin', '/radiology/settings')).body).toMatchObject({
        autoSend: false,
      });
    });
  });

  describe('automatic send (on by default)', () => {
    beforeEach(async () => {
      await setSetting(k.A.tenant, true);
    });

    it('a saved file report is sent at once: the provider gets the registered phone and no link, the record keeps no number', async () => {
      const send = jest.spyOn(provider, 'sendDocument');
      const { studyId } = await doneStudy();
      const res = await uploadPdf('radiologist', studyId);
      expect(res.status).toBe(201);
      expect(res.body.delivery).toEqual({ status: 'SENT' });
      expect(send).toHaveBeenCalledTimes(1);
      const [channel, phone, document] = send.mock.calls[0]!;
      expect(channel).toBe('WHATSAPP');
      expect(phone).toMatch(/9845012345$/);
      expect(document.caption).not.toMatch(/http|www\./i);
      const rows = await shares(studyId);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        status: 'SENT',
        automatic: true,
        sentBy: k.A.users.radiologist,
        channel: 'WHATSAPP',
      });
      // no number and no words in the record or the audit trail
      expect(JSON.stringify(rows)).not.toMatch(/98450|ready/);
      const audits = await k.owner.auditLog.findMany({
        where: {
          tenantId: k.A.tenant,
          action: 'RADIOLOGY_REPORT_SHARE',
          entityId: res.body.report.id,
        },
      });
      expect(audits).toHaveLength(1);
      expect(audits[0]!.metadata).toMatchObject({ status: 'SENT', automatic: true });
      expect(JSON.stringify(audits)).not.toMatch(/98450/);
    });

    it('a typed report is sent too, and a technician who uploads is the person of record', async () => {
      const send = jest.spyOn(provider, 'sendDocument');
      const one = await doneStudy();
      expect((await typed('radiologist', one.studyId)).body.delivery).toEqual({ status: 'SENT' });
      const two = await doneStudy();
      const res = await uploadPdf('tech', two.studyId);
      expect(res.body.delivery).toEqual({ status: 'SENT' });
      expect((await shares(two.studyId))[0]).toMatchObject({ sentBy: k.A.users.tech });
      expect(send).toHaveBeenCalledTimes(2);
    });

    it('a new version is a new report: it is sent again, and the double-send guard still stops a manual send straight after', async () => {
      const send = jest.spyOn(provider, 'sendDocument');
      const { studyId } = await doneStudy();
      const first = await typed('radiologist', studyId);
      expect(first.body.delivery.status).toBe('SENT');
      const edit = await k.put(k.A, 'radiologist', `/radiology/studies/${studyId}/report/typed`, {
        findings: 'Clear lungs. Old rib fracture.',
        impression: 'Old fracture.',
        reason: 'Added a finding',
      });
      expect(edit.body.delivery.status).toBe('SENT');
      expect(send).toHaveBeenCalledTimes(2);
      // pressing Send right after the automatic one is the double click the guard exists for
      const again = await k.post(k.A, 'tech', `/radiology/reports/${edit.body.report.id}/share`);
      expect(again.status).toBe(409);
      expect(again.body.reason).toBe('SHARE_TOO_SOON');
      expect(send).toHaveBeenCalledTimes(2);
      expect((await shares(studyId)).map((r) => r.status)).toEqual(['SENT', 'SENT']);
    });

    it('a patient with no phone number: the report is saved, nothing is sent, and "not sent: no number" is recorded', async () => {
      const send = jest.spyOn(provider, 'sendDocument');
      for (const phone of [null, 'not a number']) {
        const { studyId } = await doneStudy(phone);
        const res = await uploadPdf('radiologist', studyId);
        expect(res.status).toBe(201);
        expect(res.body.delivery).toEqual({ status: 'NOT_SENT_NO_PHONE' });
        expect(res.body.studyStatus).toBe('REPORTED');
        expect((await shares(studyId)).map((r) => [r.status, r.automatic])).toEqual([
          ['NOT_SENT_NO_PHONE', true],
        ]);
      }
      expect(send).not.toHaveBeenCalled();
    });

    it('when the provider fails the report is still saved, and a FAILED record is kept (a person can send again later)', async () => {
      jest.spyOn(provider, 'sendDocument').mockRejectedValueOnce(new Error('gateway down 98450'));
      const { studyId } = await doneStudy();
      const res = await uploadPdf('radiologist', studyId);
      expect(res.status).toBe(201);
      expect(res.body.delivery).toEqual({ status: 'FAILED' });
      expect(JSON.stringify(res.body)).not.toMatch(/gateway|98450/);
      expect((await shares(studyId)).map((r) => [r.status, r.automatic])).toEqual([
        ['FAILED', true],
      ]);
      expect(
        (await k.owner.radiologyStudy.findUniqueOrThrow({ where: { id: studyId } })).status,
      ).toBe('REPORTED');
      const manual = await k.post(k.A, 'tech', `/radiology/reports/${res.body.report.id}/share`);
      expect(manual.status).toBe(201);
    });
  });

  describe('automatic send switched off', () => {
    it('the report is saved, nothing is sent and nothing is recorded; the notice is still left; Send by hand works', async () => {
      const send = jest.spyOn(provider, 'sendDocument');
      const put = await k.put(k.A, 'admin', '/radiology/settings', { autoSend: false });
      expect(put.status).toBe(200);
      const { studyId } = await doneStudy();
      const res = await uploadPdf('radiologist', studyId);
      expect(res.status).toBe(201);
      expect(res.body.delivery).toEqual({ status: 'OFF' });
      expect(send).not.toHaveBeenCalled();
      expect(await shares(studyId)).toHaveLength(0);
      expect(await k.owner.radiologyReportNotice.count({ where: { studyId } })).toBe(1);
      const manual = await k.post(k.A, 'tech', `/radiology/reports/${res.body.report.id}/share`);
      expect(manual.status).toBe(201);
      expect(send).toHaveBeenCalledTimes(1);
      expect((await shares(studyId))[0]).toMatchObject({ status: 'SENT', automatic: false });
      await setSetting(k.A.tenant, true);
    });

    it("one hospital's setting never changes another's", async () => {
      await setSetting(k.A.tenant, false);
      await setSetting(k.B.tenant, true);
      const send = jest.spyOn(provider, 'sendDocument');
      const p = await k.paidScans(k.B);
      const studyId = p.studyIds[0]!;
      expect((await k.post(k.B, 'tech', `/radiology/studies/${studyId}/complete`, {})).status).toBe(
        200,
      );
      const study = await k.owner.radiologyStudy.findUniqueOrThrow({ where: { id: studyId } });
      await k.owner.patient.update({
        where: { id: study.patientId },
        data: { phone: '98450 12345' },
      });
      const res = await k
        .http()
        .post(`/radiology/studies/${studyId}/report`)
        .set(k.as(k.B, 'radiologist'))
        .attach('file', makePdf({ text: 'x' }), {
          filename: 'r.pdf',
          contentType: 'application/pdf',
        });
      expect(res.body.delivery).toEqual({ status: 'SENT' });
      expect(send).toHaveBeenCalledTimes(1);
      await setSetting(k.A.tenant, true);
    });
  });

  describe('GET and PUT /radiology/settings', () => {
    it('reads the default (on), changes it, and writes a field-names-only audit row only when the value changes', async () => {
      const before = await k.owner.auditLog.count({
        where: { tenantId: k.A.tenant, action: 'RADIOLOGY_SETTINGS_CHANGE' },
      });
      const first = await k.get(k.A, 'admin', '/radiology/settings');
      expect(first.status).toBe(200);
      expect(first.body).toMatchObject({ autoSend: true });
      const off = await k.put(k.A, 'admin', '/radiology/settings', { autoSend: false });
      expect(off.body).toMatchObject({ autoSend: false });
      expect((await k.get(k.A, 'adminAll', '/radiology/settings')).body).toMatchObject({
        autoSend: false,
      });
      // the same value again changes nothing and writes nothing
      await k.put(k.A, 'admin', '/radiology/settings', { autoSend: false });
      const on = await k.put(k.A, 'adminAll', '/radiology/settings', { autoSend: true });
      expect(on.body).toMatchObject({ autoSend: true });
      const audits = await k.owner.auditLog.findMany({
        where: { tenantId: k.A.tenant, action: 'RADIOLOGY_SETTINGS_CHANGE' },
        orderBy: { createdAt: 'asc' },
      });
      expect(audits).toHaveLength(before + 2);
      expect(audits.at(-1)!.metadata).toEqual({ changed: ['autoSend'], autoSend: true });
      const rows = await k.owner.radiologySetting.findMany({ where: { tenantId: k.A.tenant } });
      expect(rows).toHaveLength(1);
      expect(rows[0]!.updatedBy).toBe(k.A.users.adminAll);
    });

    it('refuses a bad body, and everyone without radiology.settings.write (and 401 without a token)', async () => {
      for (const body of [{}, { autoSend: 'yes' }, { autoSend: 1 }, { autoSend: null }]) {
        expect((await k.put(k.A, 'admin', '/radiology/settings', body)).status).toBe(400);
      }
      for (const who of ['tech', 'radiologist', 'radCounter', 'doc', 'recv', 'nobody']) {
        expect((await k.get(k.A, who, '/radiology/settings')).status).toBe(403);
        expect((await k.put(k.A, who, '/radiology/settings', { autoSend: false })).status).toBe(
          403,
        );
      }
      expect((await k.http().get('/radiology/settings')).status).toBe(401);
      // Radiology is off in the EAST branch
      expect((await k.get(k.A, 'adminEast', '/radiology/settings')).status).toBe(403);
    });
  });

  describe("the doctor's New scan report notice", () => {
    beforeEach(async () => {
      await setSetting(k.A.tenant, false);
    });
    afterAll(async () => {
      await setSetting(k.A.tenant, true);
    });

    it("the visit's doctor sees one unseen notice; another doctor and the radiology staff see none", async () => {
      const { studyId, visitId } = await doneStudy();
      const res = await uploadPdf('radiologist', studyId);
      expect(res.status).toBe(201);
      const mine = await k.get(k.A, 'doc', '/radiology/notices');
      expect(mine.status).toBe(200);
      expect(mine.body.count).toBeGreaterThanOrEqual(1);
      expect(mine.body.visits).toContainEqual({ visitId, reports: 1 });
      const other = await k.get(k.A, 'doc2', '/radiology/notices');
      expect(other.body).toEqual({ count: 0, visits: [] });
      // staff with no doctor profile have none
      expect((await k.get(k.A, 'radiologist', '/radiology/notices')).body).toEqual({
        count: 0,
        visits: [],
      });
      // the answer holds ids and counts only
      expect(JSON.stringify(mine.body)).not.toMatch(/Patient|uhid|RD/);
    });

    it('opening the report clears it (and only for that doctor); a new version brings it back', async () => {
      const { studyId, visitId } = await doneStudy();
      const saved = await typed('radiologist', studyId);
      const reportId = saved.body.report.id as string;
      const visit = await k.get(k.A, 'doc', `/radiology/visits/${visitId}/studies`);
      expect(visit.body.items[0].report.unseen).toBe(true);
      // another doctor opening is refused and clears nothing
      expect((await k.get(k.A, 'doc2', `/radiology/reports/${reportId}/file`)).status).toBe(404);
      // radiology staff opening does not clear the doctor's notice
      expect((await k.get(k.A, 'radiologist', `/radiology/reports/${reportId}/file`)).status).toBe(
        200,
      );
      expect((await k.get(k.A, 'doc', '/radiology/notices')).body.visits).toContainEqual({
        visitId,
        reports: 1,
      });
      // the doctor opens it: seen
      const file = await k.get(k.A, 'doc', `/radiology/reports/${reportId}/file`);
      expect(file.status).toBe(200);
      const notice = await k.owner.radiologyReportNotice.findFirstOrThrow({ where: { reportId } });
      expect(notice.seenAt).not.toBeNull();
      expect((await k.get(k.A, 'doc', '/radiology/notices')).body.visits).not.toContainEqual(
        expect.objectContaining({ visitId }),
      );
      const seen = await k.get(k.A, 'doc', `/radiology/visits/${visitId}/studies`);
      expect(seen.body.items[0].report.unseen).toBe(false);
      // the edit makes a new report version: a new notice
      const edit = await k.put(k.A, 'radiologist', `/radiology/studies/${studyId}/report/typed`, {
        findings: 'Changed.',
        impression: 'Changed.',
        reason: 'A correction',
      });
      expect(edit.status).toBe(200);
      expect((await k.get(k.A, 'doc', '/radiology/notices')).body.visits).toContainEqual({
        visitId,
        reports: 1,
      });
      // the typed copy's print-data marks it seen as well
      const printed = await k.get(
        k.A,
        'doc',
        `/radiology/reports/${edit.body.report.id}/print-data`,
      );
      expect(printed.status).toBe(200);
      expect((await k.get(k.A, 'doc', '/radiology/notices')).body.visits).not.toContainEqual(
        expect.objectContaining({ visitId }),
      );
    });

    it('is 401 without a token and 403 without the permission', async () => {
      expect((await k.http().get('/radiology/notices')).status).toBe(401);
      expect((await k.get(k.A, 'nobody', '/radiology/notices')).status).toBe(403);
      expect((await k.get(k.A, 'recvLab', '/radiology/notices')).status).toBe(403);
    });

    it('the database lets a notice be marked seen once and nothing else', async () => {
      const { studyId } = await doneStudy();
      await uploadPdf('radiologist', studyId);
      const n = await k.owner.radiologyReportNotice.findFirstOrThrow({ where: { studyId } });
      await expect(
        k.owner.radiologyReportNotice.update({
          where: { id: n.id },
          data: { doctorProfileId: k.B.doctorProfile },
        }),
      ).rejects.toThrow();
      await k.owner.radiologyReportNotice.update({
        where: { id: n.id },
        data: { seenAt: new Date() },
      });
      await expect(
        k.owner.radiologyReportNotice.update({ where: { id: n.id }, data: { seenAt: null } }),
      ).rejects.toThrow();
      await expect(k.owner.radiologyReportNotice.delete({ where: { id: n.id } })).rejects.toThrow();
    });
  });
});
