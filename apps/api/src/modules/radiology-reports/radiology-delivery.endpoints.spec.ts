import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MESSAGE_PROVIDER, type MessageProvider } from '../messaging/message.provider';
import { bootRadiologyKit, type RadiologyKit } from '../radiology-core/radiology-test-kit';
import { makePdf } from './report-fixtures';

/**
 * Radiology R6 (HTTP, hospigo_test): the doctor reads the report of their own patient's scan, and the report is sent to the
 * patient. A doctor of another visit gets nothing; the number of the patient is never kept; the same report is not sent
 * twice at once.
 */
describe('Radiology: doctor view and sending the report (HTTP)', () => {
  jest.setTimeout(240_000);
  let k: RadiologyKit;
  let provider: MessageProvider;

  beforeAll(async () => {
    k = await bootRadiologyKit('del');
    provider = k.app.get<MessageProvider>(MESSAGE_PROVIDER);
    // These tests press Send themselves: the automatic send (on by default) is switched off for both hospitals here and is
    // tested in radiology-auto-send.endpoints.spec.ts.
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

  /** A scan that is paid, done and reported through the real routes. Returns the visit, the scan and the report. */
  async function reported(h: typeof k.A = k.A, phone: string | null = '98450 12345') {
    const p = await k.paidScans(h);
    const studyId = p.studyIds[0]!;
    expect((await k.post(h, 'tech', `/radiology/studies/${studyId}/complete`, {})).status).toBe(
      200,
    );
    const up = await k
      .http()
      .post(`/radiology/studies/${studyId}/report`)
      .set(k.as(h, 'radiologist'))
      .attach('file', makePdf({ text: 'findings' }), {
        filename: 'report.pdf',
        contentType: 'application/pdf',
      });
    expect(up.status).toBe(201);
    const study = await k.owner.radiologyStudy.findUniqueOrThrow({ where: { id: studyId } });
    await k.owner.patient.update({ where: { id: study.patientId }, data: { phone } });
    return {
      visitId: p.visitId,
      studyId,
      reportId: up.body.report.id as string,
      patientId: study.patientId,
    };
  }

  describe('GET /radiology/notices with a newer version', () => {
    it('counts only the latest version of a report, not the one it replaced', async () => {
      const r = await reported();
      const before = (await k.get(k.A, 'doc', '/radiology/notices')).body.count as number;
      const again = await k
        .http()
        .put(`/radiology/studies/${r.studyId}/report`)
        .set(k.as(k.A, 'radiologist'))
        .field('reason', 'Side corrected')
        .attach('file', makePdf({ text: 'corrected findings' }), {
          filename: 'report-2.pdf',
          contentType: 'application/pdf',
        });
      expect(again.status).toBe(200);
      expect(again.body.report.version).toBe(2);
      const after = await k.get(k.A, 'doc', '/radiology/notices');
      expect(after.body.count).toBe(before);
    });
  });

  describe('GET /radiology/visits/:id/studies', () => {
    it("the visit's own doctor sees the scan with its current report, and can open the file (the opening is logged)", async () => {
      const r = await reported();
      const res = await k.get(k.A, 'doc', `/radiology/visits/${r.visitId}/studies`);
      expect(res.status).toBe(200);
      expect(res.body.items).toHaveLength(1);
      expect(res.body.items[0]).toMatchObject({
        id: r.studyId,
        status: 'REPORTED',
        report: { id: r.reportId, version: 1, format: 'PDF', lastSharedAt: null },
      });
      // the doctor cannot send, so the answer says nothing about the patient's phone
      expect(res.body).not.toHaveProperty('patientHasPhone');
      expect(JSON.stringify(res.body)).not.toMatch(/98450|storageKey|sha256/);
      const file = await k.get(k.A, 'doc', `/radiology/reports/${r.reportId}/file`);
      expect(file.status).toBe(200);
      expect(file.headers['content-type']).toContain('application/pdf');
      expect(file.headers['content-disposition']).toContain('inline');
      const views = await k.owner.radiologyReportView.findMany({
        where: { reportId: r.reportId, viewedBy: k.A.users.doc! },
      });
      expect(views).toHaveLength(1);
    });

    it('a doctor of ANOTHER visit gets 404 for the visit, the file and the versions (as if they did not exist)', async () => {
      const r = await reported();
      expect((await k.get(k.A, 'doc2', `/radiology/visits/${r.visitId}/studies`)).status).toBe(404);
      expect((await k.get(k.A, 'doc2', `/radiology/reports/${r.reportId}/file`)).status).toBe(404);
      expect((await k.get(k.A, 'doc2', `/radiology/studies/${r.studyId}/reports`)).status).toBe(
        404,
      );
      // and a doctor has no work list: the list of every scan of the branch is for the Radiology staff
      expect((await k.get(k.A, 'doc', '/radiology/studies')).status).toBe(403);
      expect((await k.get(k.A, 'doc', `/radiology/studies/${r.studyId}`)).status).toBe(403);
      // no view was logged for the refused openings
      const views = await k.owner.radiologyReportView.count({
        where: { reportId: r.reportId, viewedBy: k.A.users.doc2! },
      });
      expect(views).toBe(0);
    });

    it('is 401 without a token, 403 without the permission or with Radiology off for the branch, 404 across hospitals', async () => {
      const r = await reported();
      expect((await k.http().get(`/radiology/visits/${r.visitId}/studies`)).status).toBe(401);
      expect((await k.get(k.A, 'nobody', `/radiology/visits/${r.visitId}/studies`)).status).toBe(
        403,
      );
      expect((await k.get(k.A, 'adminEast', `/radiology/visits/${r.visitId}/studies`)).status).toBe(
        403,
      );
      expect(
        (await k.get(k.A, 'radCounter', `/radiology/visits/${r.visitId}/studies`)).status,
      ).toBe(403);
      // the radiologist of hospital B cannot see hospital A's visit
      expect(
        (await k.get(k.B, 'radiologist', `/radiology/visits/${r.visitId}/studies`)).status,
      ).toBe(404);
      expect(
        (await k.get(k.B, 'radiologist', `/radiology/reports/${r.reportId}/file`)).status,
      ).toBe(404);
      expect(
        (await k.get(k.A, 'radiologist', '/radiology/visits/not%20valid/studies')).status,
      ).toBe(400);
    });

    it('the radiologist sees any visit of the branch, and learns whether sending can work, never the number', async () => {
      const r = await reported();
      const res = await k.get(k.A, 'radiologist', `/radiology/visits/${r.visitId}/studies`);
      expect(res.status).toBe(200);
      expect(res.body.patientHasPhone).toBe(true);
      expect(JSON.stringify(res.body)).not.toMatch(/98450|\+91/);
      const none = await reported(k.A, null);
      const res2 = await k.get(k.A, 'radiologist', `/radiology/visits/${none.visitId}/studies`);
      expect(res2.body.patientHasPhone).toBe(false);
    });
  });

  describe('POST /radiology/reports/:id/share', () => {
    it('sends the report file through the provider from the hospital number, keeps NO number and NO words, and writes a field-names-only audit row', async () => {
      const r = await reported();
      const send = jest.spyOn(provider, 'sendDocument').mockResolvedValue();
      const res = await k.post(k.A, 'radiologist', `/radiology/reports/${r.reportId}/share`);
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ reportId: r.reportId, channel: 'WHATSAPP', status: 'SENT' });
      expect(send).toHaveBeenCalledTimes(1);
      const [channel, phone, document, options] = send.mock.calls[0]!;
      expect(channel).toBe('WHATSAPP');
      expect(phone).toBe('+919845012345');
      // the report file goes with a short text from the hospital's own number; no link
      expect(document.caption).toMatch(/report is attached/);
      expect(document.contentType).toBe('application/pdf');
      expect(document.caption).not.toMatch(/http|www\./i);
      expect(options?.sender?.senderNumber).toBe('+918041234567');
      const rows = await k.owner.radiologyReportShare.findMany({ where: { reportId: r.reportId } });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        status: 'SENT',
        channel: 'WHATSAPP',
        sentBy: k.A.users.radiologist,
      });
      expect(JSON.stringify(rows)).not.toMatch(/98450|\+91|ready/);
      const audits = await k.owner.auditLog.findMany({
        where: { tenantId: k.A.tenant, entityId: r.reportId, action: 'RADIOLOGY_REPORT_SHARE' },
      });
      expect(audits).toHaveLength(1);
      expect(JSON.stringify(audits[0]!.metadata)).not.toMatch(/98450|\+91|ready/);
      // the doctor's view now shows when it was sent
      const view = await k.get(k.A, 'doc', `/radiology/visits/${r.visitId}/studies`);
      expect(view.body.items[0].report.lastSharedAt).toBe(res.body.sentAt);
    });

    it('the same report is not sent again within the cooldown (a double click or a replay sends once)', async () => {
      const r = await reported();
      const send = jest.spyOn(provider, 'sendDocument').mockResolvedValue();
      const first = await k.post(k.A, 'radiologist', `/radiology/reports/${r.reportId}/share`);
      expect(first.status).toBe(201);
      const again = await k.post(k.A, 'radiologist', `/radiology/reports/${r.reportId}/share`);
      expect(again.status).toBe(409);
      expect(again.body.reason).toBe('SHARE_TOO_SOON');
      expect(send).toHaveBeenCalledTimes(1);
    });

    it('two sends at the same moment: exactly one goes out', async () => {
      const r = await reported();
      const send = jest.spyOn(provider, 'sendDocument').mockResolvedValue();
      const both = await Promise.all([
        k.post(k.A, 'radiologist', `/radiology/reports/${r.reportId}/share`),
        k.post(k.A, 'radiologist', `/radiology/reports/${r.reportId}/share`),
      ]);
      expect(both.map((x) => x.status).sort()).toEqual([201, 409]);
      expect(send).toHaveBeenCalledTimes(1);
      expect(await k.owner.radiologyReportShare.count({ where: { reportId: r.reportId } })).toBe(1);
    });

    it('a patient with no phone (or a bad one) is refused before anything is sent', async () => {
      const send = jest.spyOn(provider, 'sendDocument').mockResolvedValue();
      const none = await reported(k.A, null);
      const res = await k.post(k.A, 'radiologist', `/radiology/reports/${none.reportId}/share`);
      expect(res.status).toBe(409);
      expect(res.body.reason).toBe('PATIENT_PHONE_MISSING');
      const bad = await reported(k.A, '12345');
      expect(
        (await k.post(k.A, 'radiologist', `/radiology/reports/${bad.reportId}/share`)).status,
      ).toBe(409);
      expect(send).not.toHaveBeenCalled();
      expect(
        await k.owner.radiologyReportShare.count({
          where: { reportId: { in: [none.reportId, bad.reportId] } },
        }),
      ).toBe(0);
    });

    it('only the current version can be sent; an older version answers 409', async () => {
      const r = await reported();
      const rep = await k
        .http()
        .put(`/radiology/studies/${r.studyId}/report`)
        .set(k.as(k.A, 'radiologist'))
        .field('reason', 'Corrected the side')
        .attach('file', makePdf({ text: 'second' }), {
          filename: 'v2.pdf',
          contentType: 'application/pdf',
        });
      expect(rep.status).toBe(200);
      jest.spyOn(provider, 'sendDocument').mockResolvedValue();
      const old = await k.post(k.A, 'radiologist', `/radiology/reports/${r.reportId}/share`);
      expect(old.status).toBe(409);
      expect(old.body.reason).toBe('NOT_CURRENT');
      expect(
        (await k.post(k.A, 'radiologist', `/radiology/reports/${rep.body.report.id}/share`)).status,
      ).toBe(201);
    });

    it('when the provider fails, the caller is told (502) and a FAILED record is kept; a retry is allowed', async () => {
      const r = await reported();
      const send = jest
        .spyOn(provider, 'sendDocument')
        .mockRejectedValueOnce(new Error('gateway down'));
      const res = await k.post(k.A, 'radiologist', `/radiology/reports/${r.reportId}/share`);
      expect(res.status).toBe(502);
      expect(res.body.reason).toBe('SEND_FAILED');
      expect(JSON.stringify(res.body)).not.toMatch(/gateway|98450/);
      const rows = await k.owner.radiologyReportShare.findMany({ where: { reportId: r.reportId } });
      expect(rows.map((x) => x.status)).toEqual(['FAILED']);
      send.mockResolvedValue();
      expect(
        (await k.post(k.A, 'radiologist', `/radiology/reports/${r.reportId}/share`)).status,
      ).toBe(201);
    });

    it('needs radiology.report.share: the doctor, counter and a person with no role get 403 (the technician holds it); no token is 401', async () => {
      const r = await reported();
      const send = jest.spyOn(provider, 'sendDocument').mockResolvedValue();
      for (const who of ['doc', 'radCounter', 'nobody', 'adminEast']) {
        expect((await k.post(k.A, who, `/radiology/reports/${r.reportId}/share`)).status).toBe(403);
      }
      expect((await k.http().post(`/radiology/reports/${r.reportId}/share`)).status).toBe(401);
      expect(send).not.toHaveBeenCalled();
    });

    it("another hospital's radiologist cannot send this report (404), and an unknown id is 404", async () => {
      const r = await reported();
      const send = jest.spyOn(provider, 'sendDocument').mockResolvedValue();
      expect(
        (await k.post(k.B, 'radiologist', `/radiology/reports/${r.reportId}/share`)).status,
      ).toBe(404);
      expect(
        (await k.post(k.A, 'radiologist', '/radiology/reports/does-not-exist/share')).status,
      ).toBe(404);
      expect(send).not.toHaveBeenCalled();
    });
  });

  describe('the database', () => {
    it('refuses to change or delete a share record', async () => {
      const r = await reported();
      jest.spyOn(provider, 'sendDocument').mockResolvedValue();
      await k.post(k.A, 'radiologist', `/radiology/reports/${r.reportId}/share`);
      const row = (await k.owner.radiologyReportShare.findFirst({
        where: { reportId: r.reportId },
      }))!;
      await expect(
        k.owner.radiologyReportShare.update({ where: { id: row.id }, data: { status: 'FAILED' } }),
      ).rejects.toThrow();
      await expect(
        k.owner.radiologyReportShare.delete({ where: { id: row.id } }),
      ).rejects.toThrow();
    });
  });

  describe('the upload rate limit', () => {
    it('the third upload of a person within the minute is 429 when the limit is 2 (Retry-After is sent)', async () => {
      const before = process.env.RADIOLOGY_RATE_LIMIT_UPLOAD_PER_MIN;
      process.env.RADIOLOGY_RATE_LIMIT_UPLOAD_PER_MIN = '2';
      try {
        const statuses: number[] = [];
        let retryAfter: string | undefined;
        for (let i = 0; i < 3; i += 1) {
          const res = await k
            .http()
            .post('/radiology/studies/any-study/report')
            .set(k.as(k.B, 'radiologist'));
          statuses.push(res.status);
          retryAfter = res.headers['retry-after'] ?? retryAfter;
        }
        expect(statuses.slice(0, 2)).not.toContain(429);
        expect(statuses[2]).toBe(429);
        expect(retryAfter).toBeDefined();
      } finally {
        if (before === undefined) {
          delete process.env.RADIOLOGY_RATE_LIMIT_UPLOAD_PER_MIN;
        } else {
          process.env.RADIOLOGY_RATE_LIMIT_UPLOAD_PER_MIN = before;
        }
      }
    });
  });

  describe('the Postman collection (postman/collections/hospigo-radiology.postman_collection.json)', () => {
    type Item = {
      name: string;
      item?: Item[];
      event?: Array<{ listen: string; script: { exec: string[] } }>;
      request?: { header: Array<{ key: string; value: string }> };
    };
    const text = readFileSync(
      join(
        __dirname,
        '../../../../../postman/collections/hospigo-radiology.postman_collection.json',
      ),
      'utf8',
    );
    const collection = JSON.parse(text) as {
      item: Item[];
      variable: Array<{ key: string; value: string }>;
    };
    const requests = (items: Item[]): Item[] =>
      items.flatMap((i) => (i.item ? requests(i.item) : [i]));

    it('holds no token, no password and no key; the passwords come only from the environment', () => {
      expect(text).not.toMatch(/eyJ/);
      expect(text).not.toMatch(/Bearer [^{]/);
      expect(text.match(/\{\{staffPassword\}\}/g)!.length).toBeGreaterThanOrEqual(5);
      expect(JSON.stringify(collection.variable)).not.toMatch(/password|secret|token/i);
      expect(text).not.toMatch(/localhost/);
    });

    it('every request checks its answer, a signed-in request uses a collection variable for its token', () => {
      const list = requests(collection.item);
      expect(list.length).toBeGreaterThan(40);
      for (const r of list) {
        expect(
          r.event?.some((e) => e.listen === 'test' && e.script.exec.join('').includes('pm.')),
        ).toBe(true);
        for (const h of r.request!.header.filter((x) => x.key === 'Authorization')) {
          expect(h.value).toMatch(/^Bearer \{\{r[A-Za-z]+\}\}$/);
        }
      }
    });

    it('the upload step builds a multipart body that the API accepts as a real PDF report', async () => {
      const upload = requests(collection.item).find((r) => r.name.startsWith('32 '))!;
      const script = upload.event!.find((e) => e.listen === 'prerequest')!.script.exec.join('\n');
      const sent: { headers: Record<string, string>; body: string } = { headers: {}, body: '' };
      const pm = {
        request: {
          headers: {
            upsert: (h: { key: string; value: string }) => (sent.headers[h.key] = h.value),
          },
          body: { update: (b: { mode: string; raw: string }) => (sent.body = b.raw) },
        },
      };
      new Function('pm', script)(pm);
      expect(sent.headers['Content-Type']).toMatch(/^multipart\/form-data; boundary=----MT/);
      const p = await k.paidScans(k.A);
      const id = p.studyIds[0]!;
      expect((await k.post(k.A, 'tech', `/radiology/studies/${id}/complete`, {})).status).toBe(200);
      const res = await k
        .http()
        .post(`/radiology/studies/${id}/report`)
        .set(k.as(k.A, 'radiologist'))
        .set('Content-Type', sent.headers['Content-Type']!)
        .send(Buffer.from(sent.body, 'latin1'));
      expect(res.status).toBe(201);
      expect(res.body.report).toMatchObject({ format: 'PDF', version: 1 });
      expect(res.body.studyStatus).toBe('REPORTED');
    });
  });
});
