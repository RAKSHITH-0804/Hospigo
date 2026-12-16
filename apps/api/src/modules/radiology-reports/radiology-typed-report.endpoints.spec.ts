import {
  bootRadiologyKit,
  type Loose,
  type RadiologyKit,
} from '../radiology-core/radiology-test-kit';
import { makePdf } from './report-fixtures';

/**
 * Radiology fixes, group (b) (HTTP, hospigo_test): the typed report. The radiologist types Findings and Impression; the
 * text is kept as a version (no file), served as a PDF made on the server, and edited as a NEW version with a reason.
 * Only the radiologist may type or edit the text; a technician may upload the file and new file versions.
 */
describe('Radiology: the typed report (HTTP)', () => {
  jest.setTimeout(240_000);
  let k: RadiologyKit;

  beforeAll(async () => {
    k = await bootRadiologyKit('typ');
    // sending is tested on its own: the automatic send is switched off here so these tests do not depend on it
    await k.owner.radiologySetting.create({ data: { tenantId: k.A.tenant, autoSend: false } });
    await k.owner.radiologySetting.create({ data: { tenantId: k.B.tenant, autoSend: false } });
  });
  afterAll(async () => {
    await k.close();
  });

  const text = {
    findings: 'The lungs are clear. No pleural effusion.\nHeart size is normal.',
    impression: 'Normal chest radiograph.',
  };

  async function doneStudy(h: typeof k.A = k.A) {
    const p = await k.paidScans(h);
    const studyId = p.studyIds[0]!;
    expect((await k.post(h, 'tech', `/radiology/studies/${studyId}/complete`, {})).status).toBe(
      200,
    );
    return { studyId, visitId: p.visitId };
  }
  const typed = (who: string, id: string, body: object, h: typeof k.A = k.A) =>
    k.post(h, who, `/radiology/studies/${id}/report/typed`, body);
  const retype = (who: string, id: string, body: object, h: typeof k.A = k.A) =>
    k.put(h, who, `/radiology/studies/${id}/report/typed`, body);
  const rows = (studyId: string) =>
    k.owner.radiologyReport.findMany({ where: { studyId }, orderBy: { version: 'asc' } });

  /** A binary answer (the PDF) as a buffer. */
  function binary(who: string, url: string, h: typeof k.A = k.A) {
    return k
      .http()
      .get(url)
      .set(k.as(h, who))
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
  }

  describe('typing the first report', () => {
    it('the radiologist types it: the scan becomes REPORTED, the text is kept as version 1 with no file, and it opens as a PDF', async () => {
      const { studyId } = await doneStudy();
      const res = await typed('radiologist', studyId, text);
      expect(res.status).toBe(201);
      expect(res.body.studyStatus).toBe('REPORTED');
      expect(res.body.report).toMatchObject({
        version: 1,
        format: 'TYPED',
        contentType: null,
        sizeBytes: null,
        originalFilename: null,
        isCurrent: true,
      });
      // the answer carries who saved it and no text
      expect(res.body.report.uploadedBy.id).toBe(k.A.users.radiologist);
      expect(JSON.stringify(res.body.report)).not.toContain('lungs');
      const [row] = await rows(studyId);
      expect(row).toMatchObject({
        format: 'TYPED',
        storageKey: null,
        sha256: null,
        findings: text.findings,
        impression: text.impression,
        uploadedBy: k.A.users.radiologist,
      });
      const file = await binary('radiologist', `/radiology/reports/${row!.id}/file`);
      expect(file.status).toBe(200);
      expect(file.headers['content-type']).toContain('application/pdf');
      expect(file.headers['content-disposition']).toContain('inline');
      expect((file.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
      expect((file.body as Buffer).length).toBeGreaterThan(1000);
      // the opening is logged and the audit trail holds no text
      expect(await k.owner.radiologyReportView.count({ where: { reportId: row!.id } })).toBe(1);
      const audits = await k.owner.auditLog.findMany({
        where: { tenantId: k.A.tenant, entityId: studyId, action: 'RADIOLOGY_REPORT_UPLOAD' },
      });
      expect(audits).toHaveLength(1);
      expect(audits[0]!.metadata).toEqual({ version: 1, format: 'TYPED' });
    });

    it('print-data returns the text and the details for the letterhead copy (and logs the opening)', async () => {
      const { studyId } = await doneStudy();
      const saved = await typed('radiologist', studyId, text);
      const id = saved.body.report.id as string;
      const res = await k.get(k.A, 'radiologist', `/radiology/reports/${id}/print-data`);
      expect(res.status).toBe(200);
      expect(res.body.report).toMatchObject({
        id,
        version: 1,
        isCurrent: true,
        findings: text.findings,
        impression: text.impression,
        reason: null,
      });
      expect(res.body.radiologistName).toBe('Person radiologist A');
      expect(res.body.scan).toMatchObject({ name: 'X-ray chest PA view', modality: 'XRAY' });
      expect(res.body.patient).toMatchObject({ gender: 'F' });
      expect(res.body.patient.uhid).toMatch(/^RD/);
      expect(typeof res.body.doctorName).toBe('string');
      expect(await k.owner.radiologyReportView.count({ where: { reportId: id } })).toBe(1);
      // a file report has no typed copy
      const other = await doneStudy();
      const pdf = await k
        .http()
        .post(`/radiology/studies/${other.studyId}/report`)
        .set(k.as(k.A, 'radiologist'))
        .attach('file', makePdf({ text: 'x' }), {
          filename: 'r.pdf',
          contentType: 'application/pdf',
        });
      expect(pdf.status).toBe(201);
      const refused = await k.get(
        k.A,
        'radiologist',
        `/radiology/reports/${pdf.body.report.id}/print-data`,
      );
      expect(refused.status).toBe(409);
      expect(refused.body.reason).toBe('NOT_TYPED');
    });

    it('Findings and Impression are both required, bounded and plain text', async () => {
      const { studyId } = await doneStudy();
      const bad = async (body: object, field: string, reason: string) => {
        const r = await typed('radiologist', studyId, body);
        expect(r.status).toBe(400);
        expect(r.body).toMatchObject({ field, reason });
      };
      await bad({ impression: 'x' }, 'findings', 'REQUIRED');
      await bad({ findings: '   ', impression: 'x' }, 'findings', 'REQUIRED');
      await bad({ findings: 'x' }, 'impression', 'REQUIRED');
      await bad({ findings: 'x'.repeat(20_001), impression: 'x' }, 'findings', 'TOO_LONG');
      await bad({ findings: 'x', impression: 'x'.repeat(5_001) }, 'impression', 'TOO_LONG');
      await bad({ findings: 'a\u0000b', impression: 'x' }, 'findings', 'INVALID_CHARACTERS');
      await bad({ findings: 12, impression: 'x' }, 'findings', 'REQUIRED');
      // nothing was written
      expect(await rows(studyId)).toHaveLength(0);
      expect(
        (await k.owner.radiologyStudy.findUniqueOrThrow({ where: { id: studyId } })).status,
      ).toBe('DONE');
      // the longest allowed text is accepted
      const ok = await typed('radiologist', studyId, {
        findings: 'x'.repeat(20_000),
        impression: 'y'.repeat(5_000),
      });
      expect(ok.status).toBe(201);
    });

    it('line breaks of any kind are kept as one kind, and the text is trimmed', async () => {
      const { studyId } = await doneStudy();
      await typed('radiologist', studyId, {
        findings: '  line one\r\nline two\rline three  ',
        impression: ' ok ',
      });
      const [row] = await rows(studyId);
      expect(row!.findings).toBe('line one\nline two\nline three');
      expect(row!.impression).toBe('ok');
    });

    it('only a scan that is DONE can be reported; a second first report is refused', async () => {
      const p = await k.paidScans(k.A);
      const early = await typed('radiologist', p.studyIds[0]!, text);
      expect(early.status).toBe(409);
      expect(early.body.reason).toBe('STUDY_NOT_DONE');
      const { studyId } = await doneStudy();
      expect((await typed('radiologist', studyId, text)).status).toBe(201);
      const again = await typed('radiologist', studyId, text);
      expect(again.status).toBe(409);
      expect(again.body.reason).toBe('REPORT_EXISTS');
      expect(await rows(studyId)).toHaveLength(1);
    });

    it('two radiologists typing the first report at the same moment: exactly one is saved', async () => {
      const { studyId } = await doneStudy();
      const both = await Promise.all([
        typed('radiologist', studyId, text),
        typed('radiologist', studyId, text),
      ]);
      expect(both.map((x) => x.status).sort()).toEqual([201, 409]);
      expect(await rows(studyId)).toHaveLength(1);
    });
  });

  describe('who may type', () => {
    it('only the radiologist: a technician, an admin, the reception, a doctor, nobody and no token are refused', async () => {
      const { studyId } = await doneStudy();
      for (const who of ['tech', 'adminAll', 'admin', 'recv', 'doc', 'nobody']) {
        const res = await typed(who, studyId, text);
        expect([403]).toContain(res.status);
        const edit = await retype(who, studyId, { ...text, reason: 'a reason' });
        expect(edit.status).toBe(403);
      }
      expect(
        (await k.http().post(`/radiology/studies/${studyId}/report/typed`).send(text)).status,
      ).toBe(401);
      expect(await rows(studyId)).toHaveLength(0);
    });

    it("another hospital's radiologist cannot type on this scan (404), and Radiology off for the branch is 403", async () => {
      const { studyId } = await doneStudy();
      expect((await typed('radiologist', studyId, text, k.B)).status).toBe(404);
      expect(await k.owner.radiologyReport.count({ where: { studyId } })).toBe(0);
      expect((await typed('adminEast', studyId, text)).status).toBe(403);
    });
  });

  describe('editing as a new version', () => {
    it('the radiologist edits with a reason: version 2 is current, version 1 is kept exactly as it was', async () => {
      const { studyId } = await doneStudy();
      await typed('radiologist', studyId, text);
      const [v1] = await rows(studyId);
      const edit = await retype('radiologist', studyId, {
        findings: 'The lungs are clear. A small old rib fracture on the left.',
        impression: 'Old left rib fracture. Otherwise normal.',
        reason: 'Added a missed finding',
      });
      expect(edit.status).toBe(200);
      expect(edit.body.report).toMatchObject({
        version: 2,
        format: 'TYPED',
        reason: 'Added a missed finding',
        isCurrent: true,
      });
      const all = await rows(studyId);
      expect(all.map((r) => [r.version, r.isCurrent])).toEqual([
        [1, false],
        [2, true],
      ]);
      expect(all[0]).toMatchObject({
        id: v1!.id,
        findings: text.findings,
        impression: text.impression,
      });
      expect(all[1]!.uploadedBy).toBe(k.A.users.radiologist);
      // the versions list shows who saved each version and why
      const list = await k.get(k.A, 'radiologist', `/radiology/studies/${studyId}/reports`);
      expect(list.body.items.map((i: Loose) => [i.version, i.format, i.reason])).toEqual([
        [2, 'TYPED', 'Added a missed finding'],
        [1, 'TYPED', null],
      ]);
      expect(list.body.items[0].uploadedBy.name).toBe('Person radiologist A');
      expect(JSON.stringify(list.body)).not.toContain('rib fracture');
    });

    it('a reason is required, and there must already be a report', async () => {
      const { studyId } = await doneStudy();
      const none = await retype('radiologist', studyId, { ...text, reason: 'because' });
      expect(none.status).toBe(409);
      expect(none.body.reason).toBe('NO_REPORT_YET');
      await typed('radiologist', studyId, text);
      for (const reason of [undefined, '', '  ', 'ab', 'r'.repeat(301)]) {
        const r = await retype('radiologist', studyId, { ...text, reason });
        expect(r.status).toBe(400);
        expect(r.body.field).toBe('reason');
      }
      expect(await rows(studyId)).toHaveLength(1);
    });

    it('a technician uploads a NEW FILE version over a typed report; the uploader and the reason are recorded; typed text stays with the radiologist', async () => {
      const { studyId } = await doneStudy();
      await typed('radiologist', studyId, text);
      const up = await k
        .http()
        .put(`/radiology/studies/${studyId}/report`)
        .set(k.as(k.A, 'tech'))
        .field('reason', 'Radiologist corrected the file')
        .attach('file', makePdf({ text: 'checked' }), {
          filename: 'checked.pdf',
          contentType: 'application/pdf',
        });
      expect(up.status).toBe(200);
      expect(up.body.report).toMatchObject({
        version: 2,
        format: 'PDF',
        reason: 'Radiologist corrected the file',
      });
      expect(up.body.report.uploadedBy.id).toBe(k.A.users.tech);
      const all = await rows(studyId);
      expect(all.map((r) => [r.version, r.format, r.isCurrent])).toEqual([
        [1, 'TYPED', false],
        [2, 'PDF', true],
      ]);
      // a file version carries no typed text
      expect(all[1]!.findings).toBeNull();
      // and a typed edit after a file version is a new TYPED version 3 (the radiologist)
      const back = await retype('radiologist', studyId, { ...text, reason: 'Typed it again' });
      expect(back.status).toBe(200);
      expect(back.body.report).toMatchObject({ version: 3, format: 'TYPED' });
    });

    it('a technician can upload the FIRST file report too', async () => {
      const { studyId } = await doneStudy();
      const up = await k
        .http()
        .post(`/radiology/studies/${studyId}/report`)
        .set(k.as(k.A, 'tech'))
        .attach('file', makePdf({ text: 'first' }), {
          filename: 'first.pdf',
          contentType: 'application/pdf',
        });
      expect(up.status).toBe(201);
      expect(up.body.report.uploadedBy.id).toBe(k.A.users.tech);
      expect(up.body.report.reason).toBeNull();
    });

    it('a doctor cannot upload a file version, and two edits at the same moment make one new version', async () => {
      const { studyId } = await doneStudy();
      await typed('radiologist', studyId, text);
      const denied = await k
        .http()
        .put(`/radiology/studies/${studyId}/report`)
        .set(k.as(k.A, 'doc'))
        .field('reason', 'no rights')
        .attach('file', makePdf({ text: 'x' }), {
          filename: 'x.pdf',
          contentType: 'application/pdf',
        });
      expect(denied.status).toBe(403);
      const both = await Promise.all([
        retype('radiologist', studyId, { ...text, reason: 'edit one' }),
        retype('radiologist', studyId, { ...text, reason: 'edit two' }),
      ]);
      // both are real edits one after the other: each makes the next version, never two with one number
      const all = await rows(studyId);
      expect(all.map((r) => r.version)).toEqual(
        both.every((b) => b.status === 200) ? [1, 2, 3] : [1, 2],
      );
      expect(all.filter((r) => r.isCurrent)).toHaveLength(1);
    });
  });

  describe('the database rules', () => {
    it('refuse a typed version without text, a typed version with a file, a file version with text, and a changed typed text', async () => {
      const { studyId } = await doneStudy();
      const saved = await typed('radiologist', studyId, text);
      const reportId = saved.body.report.id as string;
      const base = {
        tenantId: k.A.tenant,
        branchId: k.A.main,
        studyId,
        uploadedBy: k.A.users.radiologist!,
        isCurrent: false,
        reason: 'database rule check',
      };
      await expect(
        k.owner.radiologyReport.create({
          data: { ...base, version: 2, format: 'TYPED', findings: null, impression: null },
        }),
      ).rejects.toThrow();
      await expect(
        k.owner.radiologyReport.create({
          data: {
            ...base,
            version: 2,
            format: 'TYPED',
            findings: 'a',
            impression: 'b',
            storageKey: 'radiology/reports/x.pdf',
          },
        }),
      ).rejects.toThrow();
      await expect(
        k.owner.radiologyReport.create({
          data: {
            ...base,
            version: 2,
            format: 'PDF',
            storageKey: 'radiology/reports/x.pdf',
            contentType: 'application/pdf',
            originalFilename: 'x.pdf',
            sizeBytes: 10,
            sha256: 'a'.repeat(64),
            findings: 'sneaked text',
            impression: 'b',
          },
        }),
      ).rejects.toThrow();
      // the typed text of a version never changes after it was written
      await expect(
        k.owner.radiologyReport.update({ where: { id: reportId }, data: { findings: 'changed' } }),
      ).rejects.toThrow();
      expect(await rows(studyId)).toHaveLength(1);
    });
  });
});
