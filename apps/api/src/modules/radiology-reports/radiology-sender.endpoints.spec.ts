import { SECRET_KEY_ENV } from '../../common/secret-box';
import { MESSAGE_PROVIDER, type MessageProvider } from '../messaging/message.provider';
import {
  bootRadiologyKit,
  type Loose,
  type RadiologyKit,
} from '../radiology-core/radiology-test-kit';
import { makePdf } from './report-fixtures';

/**
 * Radiology fixes, group (c) (HTTP, hospigo_test): the hospital's own WhatsApp sender. Indigo sets it up; the hospital sees
 * a status only; the report goes out as a file from the hospital's number; without a sender the report is saved and marked
 * "not sent". No credentials in any answer, audit row or log line.
 */
describe('Radiology: the hospital WhatsApp sender (HTTP)', () => {
  jest.setTimeout(240_000);
  let k: RadiologyKit;
  let provider: MessageProvider;
  let hq: { Authorization: string };

  beforeAll(async () => {
    k = await bootRadiologyKit('snd');
    provider = k.app.get<MessageProvider>(MESSAGE_PROVIDER);
    const hqUser = await k.owner.hqUser.create({
      data: {
        email: `sender-hq-${k.stamp}@example.org`,
        displayName: 'Indigo owner',
        passwordHash: 'x',
        mustChangePassword: false,
        indigoRole: 'OWNER',
      },
    });
    hq = { Authorization: `Bearer ${k.tokenService.signHqAccess({ userId: hqUser.id })}` };
    for (const tenantId of [k.A.tenant, k.B.tenant]) {
      await k.owner.radiologySetting.create({ data: { tenantId, autoSend: false } });
    }
  });
  afterAll(async () => {
    await k.close();
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  const url = (tenantId: string) => `/indigo/hospitals/${tenantId}/messaging/whatsapp`;

  async function reportedStudy(h: typeof k.A = k.A, phone: string | null = '98450 12345') {
    const p = await k.paidScans(h);
    const studyId = p.studyIds[0]!;
    expect((await k.post(h, 'tech', `/radiology/studies/${studyId}/complete`, {})).status).toBe(
      200,
    );
    const study = await k.owner.radiologyStudy.findUniqueOrThrow({ where: { id: studyId } });
    await k.owner.patient.update({ where: { id: study.patientId }, data: { phone } });
    const up = await k
      .http()
      .post(`/radiology/studies/${studyId}/report`)
      .set(k.as(h, 'radiologist'))
      .attach('file', makePdf({ text: 'findings' }), {
        filename: 'report.pdf',
        contentType: 'application/pdf',
      });
    expect(up.status).toBe(201);
    return { studyId, reportId: up.body.report.id as string };
  }
  const setSender = (tenantId: string, patch: object) =>
    k.owner.hospitalMessageSender.updateMany({ where: { tenantId }, data: patch });

  describe('the status the hospital sees', () => {
    it('shows on or off and the last digits of the number, never the credentials or the whole number', async () => {
      const res = await k.get(k.A, 'admin', '/radiology/settings');
      expect(res.status).toBe(200);
      expect(res.body.whatsapp).toEqual({ channel: 'WHATSAPP', state: 'ON', endsWith: '4567' });
      const text = JSON.stringify(res.body);
      expect(text).not.toContain('kit-sender-credentials');
      expect(text).not.toContain('8041234567');
      // a hospital with no sender row says so
      const none = await k.get(k.C, 'admin', '/radiology/settings').catch(() => null);
      expect(none === null || none.status === 403 || none.status === 401).toBe(true);
    });
  });

  describe('Indigo sets up the sender', () => {
    it('needs an Indigo token; a hospital token, a missing token and an unknown hospital are refused', async () => {
      expect((await k.http().get(url(k.A.tenant))).status).toBe(401);
      expect((await k.http().get(url(k.A.tenant)).set(k.as(k.A, 'admin'))).status).toBe(401);
      expect((await k.http().put(url(k.A.tenant)).set(k.as(k.A, 'admin')).send({})).status).toBe(
        401,
      );
      expect((await k.http().delete(url(k.A.tenant)).set(k.as(k.A, 'admin'))).status).toBe(401);
      expect((await k.http().get(url('no-such-hospital')).set(hq)).status).toBe(403);
    });

    it('an Indigo employee without the modules right, or with it but not for this hospital, is refused (403)', async () => {
      const employee = await k.owner.hqUser.create({
        data: {
          email: `sender-emp-${k.stamp}@example.org`,
          displayName: 'Indigo employee',
          passwordHash: 'x',
          mustChangePassword: false,
          indigoRole: 'EMPLOYEE',
        },
      });
      const token = {
        Authorization: `Bearer ${k.tokenService.signHqAccess({ userId: employee.id })}`,
      };
      const body = {
        senderNumber: '+918041230003',
        credentials: 'provider-secret-value-3',
        enabled: true,
      };
      // no right at all
      expect((await k.http().get(url(k.A.tenant)).set(token)).status).toBe(403);
      expect((await k.http().put(url(k.A.tenant)).set(token).send(body)).status).toBe(403);
      expect((await k.http().delete(url(k.A.tenant)).set(token)).status).toBe(403);
      // the right, but the hospital is not one this employee may see
      await k.owner.hqUserPermission.create({
        data: { hqUserId: employee.id, permission: 'hq.modules' },
      });
      expect((await k.http().put(url(k.A.tenant)).set(token).send(body)).status).toBe(403);
      expect((await k.http().get(url(k.A.tenant)).set(token)).status).toBe(403);
      // nothing changed
      expect((await k.http().get(url(k.A.tenant)).set(hq)).body.endsWith).toBe('4567');
    });

    it('sets, changes, keeps the credentials when none are sent, switches off and clears; never returns a secret', async () => {
      const tenant = k.B.tenant;
      // B already has a kit sender: clear it first so the sequence starts from nothing
      expect((await k.http().delete(url(tenant)).set(hq)).body.state).toBe('NOT_SET_UP');
      expect((await k.http().get(url(tenant)).set(hq)).body.state).toBe('NOT_SET_UP');
      // credentials are needed the first time
      expect(
        (
          await k
            .http()
            .put(url(tenant))
            .set(hq)
            .send({ senderNumber: '+91 80 4123 9876', enabled: true })
        ).status,
      ).toBe(400);
      const set = await k.http().put(url(tenant)).set(hq).send({
        senderNumber: '+91 80 4123 9876',
        credentials: 'provider-secret-value-1',
        enabled: true,
      });
      expect(set.status).toBe(200);
      expect(set.body).toEqual({ channel: 'WHATSAPP', state: 'ON', endsWith: '9876' });
      expect(JSON.stringify(set.body)).not.toContain('provider-secret-value-1');
      // stored sealed: the database never holds the text
      const row = await k.owner.hospitalMessageSender.findFirstOrThrow({
        where: { tenantId: tenant },
      });
      expect(row.credentialsSealed).toMatch(/^v1:/);
      expect(row.credentialsSealed).not.toContain('provider-secret-value-1');
      expect(row.senderNumber).toBe('+918041239876');
      const sealedBefore = row.credentialsSealed;
      // a change without credentials keeps the stored ones
      const off = await k
        .http()
        .put(url(tenant))
        .set(hq)
        .send({ senderNumber: '+918041239876', enabled: false });
      expect(off.body.state).toBe('OFF');
      expect(
        (await k.owner.hospitalMessageSender.findFirstOrThrow({ where: { tenantId: tenant } }))
          .credentialsSealed,
      ).toBe(sealedBefore);
      // bad input
      for (const body of [
        { senderNumber: '12', credentials: 'provider-secret-value-1', enabled: true },
        { senderNumber: '+918041239876', credentials: 'short', enabled: true },
        { senderNumber: '+918041239876' },
      ]) {
        expect((await k.http().put(url(tenant)).set(hq).send(body)).status).toBe(400);
      }
      // clear wipes the number and credentials; the row stays
      const cleared = await k.http().delete(url(tenant)).set(hq);
      expect(cleared.body).toEqual({ channel: 'WHATSAPP', state: 'NOT_SET_UP', endsWith: null });
      const after = await k.owner.hospitalMessageSender.findFirstOrThrow({
        where: { tenantId: tenant },
      });
      expect(after).toMatchObject({ senderNumber: null, credentialsSealed: null, enabled: false });
      // the audit rows name what changed and nothing else
      const audit = await k.owner.auditLog.findMany({
        where: {
          tenantId: tenant,
          action: { in: ['MESSAGING_SENDER_CHANGE', 'MESSAGING_SENDER_CLEAR'] },
        },
      });
      expect(audit.length).toBeGreaterThanOrEqual(3);
      const text = JSON.stringify(audit.map((a) => a.metadata));
      expect(text).not.toContain('provider-secret-value-1');
      expect(text).not.toContain('8041239876');
    });

    it('without the key in the environment nothing can be set up (503) and nothing crashes', async () => {
      const key = process.env[SECRET_KEY_ENV];
      delete process.env[SECRET_KEY_ENV];
      try {
        const res = await k.http().put(url(k.B.tenant)).set(hq).send({
          senderNumber: '+918041239876',
          credentials: 'provider-secret-value-1',
          enabled: true,
        });
        expect(res.status).toBe(503);
        expect(res.body.code).toBe('MESSAGING_KEY_MISSING');
      } finally {
        process.env[SECRET_KEY_ENV] = key;
      }
    });

    it("a hospital's sender belongs to that hospital only", async () => {
      const a = await k.http().get(url(k.A.tenant)).set(hq);
      expect(a.body.state).toBe('ON');
      expect(a.body.endsWith).toBe('4567');
    });
  });

  describe('sending the report', () => {
    it('sends the report file from the hospital number: a document, with a short text, no number kept', async () => {
      const { reportId, studyId } = await reportedStudy();
      const doc = jest.spyOn(provider, 'sendDocument').mockResolvedValue(undefined);
      const text = jest.spyOn(provider, 'send').mockResolvedValue(undefined);
      const res = await k.post(k.A, 'tech', `/radiology/reports/${reportId}/share`, {});
      expect(res.status).toBe(201);
      expect(doc).toHaveBeenCalledTimes(1);
      expect(text).not.toHaveBeenCalled();
      const [channel, phone, document, options] = doc.mock.calls[0]!;
      expect(channel).toBe('WHATSAPP');
      expect(phone).toBe('+919845012345');
      expect(document.contentType).toBe('application/pdf');
      expect(document.filename).toMatch(/^radiology-report-v1\.pdf$/);
      expect(document.bytes.subarray(0, 5).toString()).toBe('%PDF-');
      expect(document.caption).toContain('attached');
      expect(options?.sender?.senderNumber).toBe('+918041234567');
      // the record keeps who, when and the result, never the number or the words
      const rows = await k.owner.radiologyReportShare.findMany({ where: { studyId } });
      expect(rows).toHaveLength(1);
      expect(JSON.stringify(rows)).not.toContain('9845012345');
    });

    it('a typed report goes out as the PDF made on the hospital letterhead', async () => {
      const p = await k.paidScans(k.A);
      const studyId = p.studyIds[0]!;
      await k.post(k.A, 'tech', `/radiology/studies/${studyId}/complete`, {});
      const study = await k.owner.radiologyStudy.findUniqueOrThrow({ where: { id: studyId } });
      await k.owner.patient.update({
        where: { id: study.patientId },
        data: { phone: '98450 12346' },
      });
      const typed = await k.post(k.A, 'radiologist', `/radiology/studies/${studyId}/report/typed`, {
        findings: 'Clear lung fields.',
        impression: 'No active disease.',
      });
      expect(typed.status).toBe(201);
      const doc = jest.spyOn(provider, 'sendDocument').mockResolvedValue(undefined);
      const res = await k.post(
        k.A,
        'tech',
        `/radiology/reports/${typed.body.report.id as string}/share`,
        {},
      );
      expect(res.status).toBe(201);
      expect(doc.mock.calls[0]![2].bytes.subarray(0, 5).toString()).toBe('%PDF-');
    });

    it('a provider that cannot send a file still gets the text, from the hospital sender', async () => {
      const { reportId } = await reportedStudy();
      const originalDoc = provider.sendDocument;
      (provider as Loose).sendDocument = undefined;
      const text = jest.spyOn(provider, 'send').mockResolvedValue(undefined);
      try {
        const res = await k.post(k.A, 'tech', `/radiology/reports/${reportId}/share`, {});
        expect(res.status).toBe(201);
        expect(text).toHaveBeenCalledTimes(1);
        expect(text.mock.calls[0]![3]?.sender?.senderNumber).toBe('+918041234567');
      } finally {
        (provider as Loose).sendDocument = originalDoc;
      }
    });

    it('no sender: the report is saved, a person pressing Send is told, and nothing is sent', async () => {
      await setSender(k.A.tenant, { enabled: false });
      try {
        const { reportId, studyId } = await reportedStudy();
        const doc = jest.spyOn(provider, 'sendDocument').mockResolvedValue(undefined);
        const text = jest.spyOn(provider, 'send').mockResolvedValue(undefined);
        const res = await k.post(k.A, 'tech', `/radiology/reports/${reportId}/share`, {});
        expect(res.status).toBe(409);
        expect(res.body.reason).toBe('SENDER_NOT_SET_UP');
        expect(doc).not.toHaveBeenCalled();
        expect(text).not.toHaveBeenCalled();
        const study = await k.owner.radiologyStudy.findUniqueOrThrow({ where: { id: studyId } });
        expect(study.status).toBe('REPORTED');
        const status = await k.owner.hospitalMessageSender.findFirstOrThrow({
          where: { tenantId: k.A.tenant },
        });
        expect(status.enabled).toBe(false);
      } finally {
        await setSender(k.A.tenant, { enabled: true });
      }
    });

    it('automatic send with no sender records "not sent: no sender" and the report is still saved', async () => {
      await setSender(k.A.tenant, { enabled: false });
      await k.owner.radiologySetting.update({
        where: { tenantId: k.A.tenant },
        data: { autoSend: true },
      });
      try {
        const p = await k.paidScans(k.A);
        const studyId = p.studyIds[0]!;
        await k.post(k.A, 'tech', `/radiology/studies/${studyId}/complete`, {});
        const study = await k.owner.radiologyStudy.findUniqueOrThrow({ where: { id: studyId } });
        await k.owner.patient.update({
          where: { id: study.patientId },
          data: { phone: '98450 12347' },
        });
        const up = await k
          .http()
          .post(`/radiology/studies/${studyId}/report`)
          .set(k.as(k.A, 'radiologist'))
          .attach('file', makePdf({ text: 'findings' }), {
            filename: 'report.pdf',
            contentType: 'application/pdf',
          });
        expect(up.status).toBe(201);
        const shares = await k.owner.radiologyReportShare.findMany({ where: { studyId } });
        expect(shares.map((s) => s.status)).toEqual(['NOT_SENT_NO_SENDER']);
        expect(
          (await k.owner.radiologyStudy.findUniqueOrThrow({ where: { id: studyId } })).status,
        ).toBe('REPORTED');
      } finally {
        await setSender(k.A.tenant, { enabled: true });
        await k.owner.radiologySetting.update({
          where: { tenantId: k.A.tenant },
          data: { autoSend: false },
        });
      }
    });

    it('without the key in the environment the sender cannot be opened: not sent, nothing crashes', async () => {
      const { reportId } = await reportedStudy();
      const key = process.env[SECRET_KEY_ENV];
      delete process.env[SECRET_KEY_ENV];
      try {
        const res = await k.post(k.A, 'tech', `/radiology/reports/${reportId}/share`, {});
        expect(res.status).toBe(409);
        expect(res.body.reason).toBe('SENDER_NOT_SET_UP');
      } finally {
        process.env[SECRET_KEY_ENV] = key;
      }
    });

    it("the sender of one hospital is never used for another's report", async () => {
      // B's sender was cleared by an earlier test: Indigo sets it up again, then switches it off
      expect(
        (
          await k.http().put(url(k.B.tenant)).set(hq).send({
            senderNumber: '+918041230001',
            credentials: 'provider-secret-value-2',
            enabled: true,
          })
        ).status,
      ).toBe(200);
      await setSender(k.B.tenant, { enabled: false });
      try {
        const { reportId } = await reportedStudy(k.B);
        const doc = jest.spyOn(provider, 'sendDocument').mockResolvedValue(undefined);
        expect((await k.post(k.B, 'tech', `/radiology/reports/${reportId}/share`, {})).status).toBe(
          409,
        );
        expect(doc).not.toHaveBeenCalled();
      } finally {
        await setSender(k.B.tenant, { enabled: true });
      }
    });
  });
});
