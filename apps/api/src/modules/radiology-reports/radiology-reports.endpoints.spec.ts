import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import {
  bootRadiologyKit,
  type Loose,
  type RadiologyKit,
} from '../radiology-core/radiology-test-kit';
import { REPORT_LIMITS } from '../radiology-core/radiology.config';
import { makeDocx, makeOldDoc, makePdf, makeZip } from './report-fixtures';

/**
 * Radiology R5 (HTTP, hospigo_test): the radiologist's report. A Word (.docx) or PDF file is checked by its real bytes,
 * stored per hospital, kept in versions, replaced only by the radiologist, and every opening is logged.
 */
describe('Radiology: report upload, versions and viewing (HTTP)', () => {
  jest.setTimeout(240_000);
  let k: RadiologyKit;

  beforeAll(async () => {
    k = await bootRadiologyKit('rep');
  });
  afterAll(async () => {
    await k.close();
  });

  const PDF = 'application/pdf';
  const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

  async function doneStudy(h: typeof k.A = k.A): Promise<string> {
    const p = await k.paidScans(h);
    const res = await k.post(h, 'tech', `/radiology/studies/${p.studyIds[0]}/complete`, {});
    expect(res.status).toBe(200);
    return p.studyIds[0]!;
  }
  const upload = (
    who: string,
    id: string,
    file: Buffer | null,
    filename: string,
    h: typeof k.A = k.A,
    contentType = PDF,
  ) => {
    const r = k.http().post(`/radiology/studies/${id}/report`).set(k.as(h, who));
    return file ? r.attach('file', file, { filename, contentType }) : r;
  };
  const replace = (who: string, id: string, file: Buffer, filename: string, reason?: string) => {
    let r = k.http().put(`/radiology/studies/${id}/report`).set(k.as(k.A, who));
    if (reason !== undefined) {
      r = r.field('reason', reason);
    }
    return r.attach('file', file, { filename, contentType: PDF });
  };
  const reports = (id: string) =>
    k.owner.radiologyReport.findMany({ where: { studyId: id }, orderBy: { version: 'asc' } });
  const study = (id: string) => k.owner.radiologyStudy.findUniqueOrThrow({ where: { id } });
  const root = () => process.env.STORAGE_ROOT_PATH!;

  describe('the first report', () => {
    it('a PDF is accepted: the scan becomes REPORTED, the file is stored under the hospital prefix, the row keeps its sha256', async () => {
      const id = await doneStudy();
      const pdf = makePdf({ text: 'findings' });
      const res = await upload('radiologist', id, pdf, 'chest-xray-report.pdf');
      expect(res.status).toBe(201);
      expect(res.body.studyStatus).toBe('REPORTED');
      expect(res.body.report).toMatchObject({
        version: 1,
        format: 'PDF',
        contentType: PDF,
        isCurrent: true,
        sizeBytes: pdf.length,
        originalFilename: 'chest-xray-report.pdf',
      });
      expect(res.body.report).not.toHaveProperty('storageKey');
      const [row] = await reports(id);
      expect(row!.sha256).toBe(createHash('sha256').update(pdf).digest('hex'));
      expect(row!.storageKey).toMatch(/^radiology\/reports\//);
      expect(existsSync(join(root(), k.A.tenant, row!.storageKey!))).toBe(true);
      // nothing of the file is in the database or the audit trail (a file version has no typed text)
      expect(row!.findings).toBeNull();
      expect(row!.impression).toBeNull();
      const s = await study(id);
      expect(s.status).toBe('REPORTED');
      expect(s.reportedAt).not.toBeNull();
      const audits = await k.owner.auditLog.findMany({
        where: { tenantId: k.A.tenant, entityId: id, action: 'RADIOLOGY_REPORT_UPLOAD' },
      });
      expect(audits).toHaveLength(1);
      expect(JSON.stringify(audits[0]!.metadata)).not.toMatch(/chest|\.pdf/i);
      // the work list shows the report reference
      const list = await k.get(
        k.A,
        'radiologist',
        '/radiology/studies?status=REPORTED&pageSize=100',
      );
      expect(list.body.items.find((i: Loose) => i.id === id).report).toMatchObject({
        version: 1,
        format: 'PDF',
      });
    });

    it('a Word .docx is accepted too', async () => {
      const id = await doneStudy();
      const res = await upload('radiologist', id, makeDocx(), 'report.docx', k.A, DOCX);
      expect(res.status).toBe(201);
      expect(res.body.report).toMatchObject({ format: 'DOCX', contentType: DOCX });
    });

    it('a scan that is not done yet takes no report, and nothing is stored', async () => {
      const p = await k.paidScans(k.A);
      const id = p.studyIds[0]!;
      const res = await upload('radiologist', id, makePdf(), 'r.pdf');
      expect(res.status).toBe(409);
      expect(res.body.reason).toBe('STUDY_NOT_DONE');
      expect(await reports(id)).toHaveLength(0);
      expect(existsSync(join(root(), k.A.tenant, 'radiology', 'reports', id))).toBe(false);
    });

    it('a second first-report is refused (use replace); two at the same moment leave one report and one stored file', async () => {
      const id = await doneStudy();
      const [a, b] = await Promise.all([
        upload('radiologist', id, makePdf({ text: 'one' }), 'a.pdf'),
        upload('radiologist', id, makePdf({ text: 'two' }), 'b.pdf'),
      ]);
      expect([a.status, b.status].sort()).toEqual([201, 409]);
      expect(await reports(id)).toHaveLength(1);
      expect(readdirSync(join(root(), k.A.tenant, 'radiology', 'reports', id))).toHaveLength(1);
      const again = await upload('radiologist', id, makePdf(), 'c.pdf');
      expect(again.status).toBe(409);
      expect(again.body.reason).toBe('REPORT_EXISTS');
    });
  });

  describe('files that are refused (nothing is stored, the scan is unchanged)', () => {
    const cases: Array<[string, () => Buffer, string, string, string]> = [
      [
        'a program renamed .pdf',
        () => Buffer.from('MZ\x90\x00 not a pdf'),
        'scan.pdf',
        PDF,
        'TYPE_NOT_ACCEPTED',
      ],
      [
        'plain text named .docx',
        () => Buffer.from('just text'),
        'scan.docx',
        DOCX,
        'TYPE_NOT_ACCEPTED',
      ],
      ['PDF bytes named .docx', () => makePdf(), 'scan.docx', DOCX, 'EXTENSION_MISMATCH'],
      ['Word bytes named .pdf', () => makeDocx(), 'scan.pdf', PDF, 'EXTENSION_MISMATCH'],
      [
        'an old Word file (.doc)',
        () => makeOldDoc(),
        'scan.doc',
        'application/msword',
        'OLD_WORD_NOT_ACCEPTED',
      ],
      [
        'an old Word file renamed .docx',
        () => makeOldDoc(),
        'scan.docx',
        DOCX,
        'OLD_WORD_NOT_ACCEPTED',
      ],
      [
        'a macro Word file named .docm',
        () => makeDocx(),
        'scan.docm',
        'application/vnd.ms-word.document.macroEnabled.12',
        'MACRO_WORD_NOT_ACCEPTED',
      ],
      [
        'a .docx with macros inside',
        () =>
          makeDocx({
            contentTypes:
              '<Types><Override PartName="/word/document.xml" ContentType="application/vnd.ms-word.document.macroEnabled.main+xml"/></Types>',
            extra: [{ name: 'word/vbaProject.bin', data: 'x' }],
          }),
        'scan.docx',
        DOCX,
        'MACRO_WORD_NOT_ACCEPTED',
      ],
      [
        'a .docx with an embedded object',
        () => makeDocx({ extra: [{ name: 'word/embeddings/oleObject1.bin', data: 'x' }] }),
        'scan.docx',
        DOCX,
        'EMBEDDED_OBJECTS',
      ],
      [
        'a .docx that loads a template from elsewhere',
        () =>
          makeDocx({
            extra: [
              {
                name: 'word/_rels/settings.xml.rels',
                data: '<Relationships><Relationship Type="x/attachedTemplate" Target="http://example.org/t.dotm" TargetMode="External"/></Relationships>',
              },
            ],
          }),
        'scan.docx',
        DOCX,
        'EXTERNAL_LINKS',
      ],
      [
        'a zip that is not a Word file',
        () => makeZip([{ name: 'a.txt', data: 'x' }]),
        'scan.docx',
        DOCX,
        'NOT_DOCX',
      ],
      [
        'an encrypted zip',
        () => makeDocx({ extra: [{ name: 'word/secret.xml', data: 'x', encrypted: true }] }),
        'scan.docx',
        DOCX,
        'ENCRYPTED',
      ],
      [
        'a zip that states a small size but unpacks huge',
        () =>
          makeDocx({
            extra: [{ name: 'word/media/big.bin', data: Buffer.alloc(2_000_000), statedSize: 10 }],
          }),
        'scan.docx',
        DOCX,
        'TOO_BIG_UNPACKED',
      ],
      [
        'an encrypted PDF',
        () => makePdf({ extra: '/Encrypt 5 0 R' }),
        'scan.pdf',
        PDF,
        'ENCRYPTED',
      ],
      [
        'a PDF with a script',
        () => makePdf({ extra: '/S /JavaScript /JS (app.alert(1))' }),
        'scan.pdf',
        PDF,
        'ACTIVE_CONTENT',
      ],
      [
        'a PDF that launches a program',
        () => makePdf({ extra: '/S /Launch /F (cmd.exe)' }),
        'scan.pdf',
        PDF,
        'ACTIVE_CONTENT',
      ],
      [
        'a PDF cut short (no end marker)',
        () => makePdf({ eof: false }),
        'scan.pdf',
        PDF,
        'PDF_BROKEN',
      ],
      [
        'a rich text file',
        () => Buffer.from('{\\rtf1 hello}'),
        'scan.rtf',
        'application/rtf',
        'TYPE_NOT_ACCEPTED',
      ],
    ];
    it.each(cases)('%s', async (_label, make, filename, contentType, reason) => {
      const id = await doneStudy();
      // the type the browser says is never trusted: it is always sent as it says, the bytes decide
      const res = await upload('radiologist', id, make(), filename, k.A, contentType);
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: 'RADIOLOGY_INVALID', field: 'file', reason });
      expect(await reports(id)).toHaveLength(0);
      expect((await study(id)).status).toBe('DONE');
      expect(existsSync(join(root(), k.A.tenant, 'radiology', 'reports', id))).toBe(false);
    });

    it('an empty file, no file, and a file over the size limit are refused', async () => {
      const id = await doneStudy();
      expect((await upload('radiologist', id, Buffer.alloc(0), 'r.pdf')).body.reason).toBe('EMPTY');
      const none = await upload('radiologist', id, null, 'r.pdf');
      expect(none.status).toBe(400);
      expect(none.body.reason).toBe('REQUIRED');
      const big = Buffer.concat([
        makePdf({ eof: false }),
        Buffer.alloc(REPORT_LIMITS.maxBytes),
        Buffer.from('%%EOF'),
      ]);
      const res = await upload('radiologist', id, big, 'big.pdf');
      expect(res.status).toBe(400);
      expect(res.body.reason).toBe('TOO_BIG');
      expect(await reports(id)).toHaveLength(0);
    });

    it('a file name with folders is kept only as its last part', async () => {
      const id = await doneStudy();
      const res = await upload('radiologist', id, makePdf(), '../../etc/passwd/..\\evil.pdf');
      expect(res.status).toBe(201);
      expect(res.body.report.originalFilename).toBe('evil.pdf');
      const [row] = await reports(id);
      expect(row!.storageKey).not.toMatch(/evil|\.\./);
    });
  });

  describe('who may do what', () => {
    it('only a holder of radiology.report.upload uploads (the radiologist and the technician); counter, a person with no code and another branch cannot', async () => {
      const id = await doneStudy();
      for (const who of ['radCounter', 'nobody', 'adminEast']) {
        expect((await upload(who, id, makePdf(), 'r.pdf')).status).toBe(403);
      }
      expect(
        (await k.http().post(`/radiology/studies/${id}/report`).attach('file', makePdf(), 'r.pdf'))
          .status,
      ).toBe(401);
      expect(await reports(id)).toHaveLength(0);
      expect((await upload('tech', id, makePdf(), 'r.pdf')).status).toBe(201);
      const [row] = await reports(id);
      expect(row!.uploadedBy).toBe(k.A.users.tech);
    });

    it('another hospital cannot upload to or open a scan of this hospital', async () => {
      const id = await doneStudy();
      expect((await upload('radiologist', id, makePdf(), 'r.pdf', k.B)).status).toBe(404);
      expect(await reports(id)).toHaveLength(0);
    });

    it('a new file version needs radiology.report.version (radiologist, technician, a real Admin); the counter, the Admin starting set and a person with no code cannot', async () => {
      const id = await doneStudy();
      expect((await upload('adminAll', id, makePdf(), 'r.pdf')).status).toBe(201);
      for (const who of ['admin', 'radCounter', 'nobody', 'adminEast']) {
        expect((await replace(who, id, makePdf(), 'r2.pdf', 'Correction of the side')).status).toBe(
          403,
        );
      }
      expect(await reports(id)).toHaveLength(1);
      // the technician uploads the file the radiologist checked and changed; the uploader and the reason are kept
      const res = await replace('tech', id, makePdf({ text: 'x' }), 'r2.pdf', 'Side corrected');
      expect(res.status).toBe(200);
      const rows = await reports(id);
      expect(rows).toHaveLength(2);
      const current = rows.find((r) => r.isCurrent)!;
      expect(current.uploadedBy).toBe(k.A.users.tech);
      expect(current.reason).toBe('Side corrected');
    });
  });

  describe('replacing keeps every version', () => {
    it('version 2 needs a reason, becomes the current one and the old file stays', async () => {
      const id = await doneStudy();
      await upload('radiologist', id, makePdf({ text: 'v1' }), 'v1.pdf');
      const noReason = await replace('radiologist', id, makePdf({ text: 'v2' }), 'v2.pdf');
      expect(noReason.status).toBe(400);
      expect(noReason.body.field).toBe('reason');
      expect(
        (await replace('radiologist', id, makePdf({ text: 'v2' }), 'v2.pdf', 'ab')).status,
      ).toBe(400);
      const res = await replace(
        'radiologist',
        id,
        makePdf({ text: 'v2' }),
        'v2.pdf',
        'Left and right were swapped',
      );
      expect(res.status).toBe(200);
      expect(res.body.report).toMatchObject({
        version: 2,
        isCurrent: true,
        reason: 'Left and right were swapped',
      });
      const rows = await reports(id);
      expect(rows.map((r) => [r.version, r.isCurrent])).toEqual([
        [1, false],
        [2, true],
      ]);
      for (const r of rows) {
        expect(existsSync(join(root(), k.A.tenant, r.storageKey!))).toBe(true);
      }
      expect((await study(id)).status).toBe('REPORTED');
      const versions = await k.get(k.A, 'radiologist', `/radiology/studies/${id}/reports`);
      expect(versions.body.items.map((v: Loose) => [v.version, v.isCurrent])).toEqual([
        [2, true],
        [1, false],
      ]);
      // the reason is written in the record, not in the audit trail
      const audits = await k.owner.auditLog.findMany({
        where: { tenantId: k.A.tenant, entityId: id, action: 'RADIOLOGY_REPORT_REPLACE' },
      });
      expect(audits).toHaveLength(1);
      expect(JSON.stringify(audits[0]!.metadata)).not.toMatch(/swapped/i);
      // the work list points at the new version
      const list = await k.get(
        k.A,
        'radiologist',
        '/radiology/studies?status=REPORTED&pageSize=100',
      );
      expect(list.body.items.find((i: Loose) => i.id === id).report.version).toBe(2);
    });

    it('replacing before a first report is refused', async () => {
      const id = await doneStudy();
      const res = await replace('radiologist', id, makePdf(), 'r.pdf', 'Not there yet');
      expect(res.status).toBe(409);
      expect(res.body.reason).toBe('NO_REPORT_YET');
    });

    it('a replacement is checked like a first file', async () => {
      const id = await doneStudy();
      await upload('radiologist', id, makePdf(), 'v1.pdf');
      const res = await replace('radiologist', id, makeOldDoc(), 'v2.doc', 'Wrong format');
      expect(res.status).toBe(400);
      expect(await reports(id)).toHaveLength(1);
    });

    it('two replacements at the same moment never break the version line: one current, versions without gaps', async () => {
      const id = await doneStudy();
      await upload('radiologist', id, makePdf(), 'v1.pdf');
      const results = await Promise.all([
        replace('radiologist', id, makePdf({ text: 'a' }), 'a.pdf', 'Change number one'),
        replace('radiologist', id, makePdf({ text: 'b' }), 'b.pdf', 'Change number two'),
      ]);
      for (const r of results) {
        expect([200, 409]).toContain(r.status);
      }
      const rows = await reports(id);
      expect(rows.map((r) => r.version)).toEqual(rows.map((_, i) => i + 1));
      expect(rows.filter((r) => r.isCurrent)).toHaveLength(1);
      expect(rows.at(-1)!.isCurrent).toBe(true);
      expect(readdirSync(join(root(), k.A.tenant, 'radiology', 'reports', id))).toHaveLength(
        rows.length,
      );
    });
  });

  describe('opening a report', () => {
    it('a PDF opens in the browser (inline, no sniffing, sandboxed) and the opening is logged', async () => {
      const id = await doneStudy();
      const pdf = makePdf({ text: 'open me' });
      const up = await upload('radiologist', id, pdf, 'r.pdf');
      const res = await k
        .http()
        .get(`/radiology/reports/${up.body.report.id}/file`)
        .set(k.as(k.A, 'radiologist'))
        .buffer(true)
        .parse((r, cb) => {
          const chunks: Buffer[] = [];
          r.on('data', (c: Buffer) => chunks.push(c));
          r.on('end', () => cb(null, Buffer.concat(chunks)));
        });
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('application/pdf');
      expect(res.headers['content-disposition']).toMatch(/^inline;/);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['content-security-policy']).toContain('sandbox');
      expect(res.headers['cache-control']).toContain('no-store');
      expect(Buffer.compare(res.body as Buffer, pdf)).toBe(0);
      await k.get(k.A, 'adminAll', `/radiology/reports/${up.body.report.id}/file`);
      const views = await k.owner.radiologyReportView.findMany({
        where: { reportId: up.body.report.id },
        orderBy: { createdAt: 'asc' },
      });
      expect(views.map((v) => [v.viewKind, v.viewedBy])).toEqual([
        ['VIEW', k.A.users.radiologist],
        ['VIEW', k.A.users.adminAll],
      ]);
    });

    it('a Word file is a download (attachment) and is logged as a download', async () => {
      const id = await doneStudy();
      const up = await upload('radiologist', id, makeDocx(), 'r.docx', k.A, DOCX);
      const res = await k.get(k.A, 'radiologist', `/radiology/reports/${up.body.report.id}/file`);
      expect(res.status).toBe(200);
      expect(res.headers['content-disposition']).toMatch(
        /^attachment; filename="radiology-report-v1\.docx"/,
      );
      expect(res.headers['content-type']).toContain('wordprocessingml');
      const view = await k.owner.radiologyReportView.findFirstOrThrow({
        where: { reportId: up.body.report.id },
      });
      expect(view.viewKind).toBe('DOWNLOAD');
    });

    it('an older version can still be opened; who may open: report.read holders only; other hospital and branch get nothing', async () => {
      const id = await doneStudy();
      const v1 = await upload('radiologist', id, makePdf({ text: 'v1' }), 'v1.pdf');
      await replace('radiologist', id, makePdf({ text: 'v2' }), 'v2.pdf', 'Updated impression');
      expect(
        (await k.get(k.A, 'radiologist', `/radiology/reports/${v1.body.report.id}/file`)).status,
      ).toBe(200);
      expect(
        (await k.get(k.A, 'tech', `/radiology/reports/${v1.body.report.id}/file`)).status,
      ).toBe(200);
      for (const who of ['radCounter', 'nobody', 'adminEast']) {
        expect((await k.get(k.A, who, `/radiology/reports/${v1.body.report.id}/file`)).status).toBe(
          403,
        );
      }
      expect(
        (await k.get(k.B, 'radiologist', `/radiology/reports/${v1.body.report.id}/file`)).status,
      ).toBe(404);
      expect((await k.http().get(`/radiology/reports/${v1.body.report.id}/file`)).status).toBe(401);
      // versions list: radiologist and admin yes, counter and technician no, other hospital 404
      expect((await k.get(k.A, 'adminAll', `/radiology/studies/${id}/reports`)).status).toBe(200);
      expect((await k.get(k.A, 'tech', `/radiology/studies/${id}/reports`)).status).toBe(200);
      expect((await k.get(k.A, 'radCounter', `/radiology/studies/${id}/reports`)).status).toBe(403);
      expect((await k.get(k.B, 'radiologist', `/radiology/studies/${id}/reports`)).status).toBe(
        404,
      );
    });
  });

  describe('the database keeps the records safe', () => {
    it('refuses a report on a scan that is not done, a gap in the versions, a second current version, a change and a delete', async () => {
      const waiting = await k.paidScans(k.A);
      await expect(
        k.owner.radiologyReport.create({
          data: {
            tenantId: k.A.tenant,
            branchId: k.A.main,
            studyId: waiting.studyIds[0]!,
            version: 1,
            format: 'PDF',
            storageKey: 'x',
            contentType: PDF,
            originalFilename: 'x.pdf',
            sizeBytes: 1,
            sha256: 'a'.repeat(64),
            uploadedBy: k.A.users.radiologist!,
          },
        }),
      ).rejects.toThrow();
      const id = await doneStudy();
      await upload('radiologist', id, makePdf(), 'v1.pdf');
      const [row] = await reports(id);
      const base = {
        tenantId: k.A.tenant,
        branchId: k.A.main,
        studyId: id,
        format: 'PDF',
        storageKey: 'y',
        contentType: PDF,
        originalFilename: 'y.pdf',
        sizeBytes: 1,
        sha256: 'b'.repeat(64),
        uploadedBy: k.A.users.radiologist!,
        reason: 'because it is needed',
      };
      await expect(
        k.owner.radiologyReport.create({ data: { ...base, version: 3 } }),
      ).rejects.toThrow();
      await expect(
        k.owner.radiologyReport.create({ data: { ...base, version: 2 } }),
      ).rejects.toThrow();
      await expect(
        k.owner.radiologyReport.update({
          where: { id: row!.id },
          data: { sha256: 'c'.repeat(64) },
        }),
      ).rejects.toThrow();
      await expect(k.owner.radiologyReport.delete({ where: { id: row!.id } })).rejects.toThrow();
      // a version 2 without a reason is refused
      await k.owner.radiologyReport.update({ where: { id: row!.id }, data: { isCurrent: false } });
      await expect(
        k.owner.radiologyReport.create({ data: { ...base, version: 2, reason: null } }),
      ).rejects.toThrow();
      // the view log is never changed
      const up = await replace(
        'radiologist',
        id,
        makePdf({ text: 'z' }),
        'z.pdf',
        'Added a measurement',
      );
      await k.get(k.A, 'radiologist', `/radiology/reports/${up.body.report.id}/file`);
      const view = await k.owner.radiologyReportView.findFirstOrThrow({ where: { studyId: id } });
      await expect(
        k.owner.radiologyReportView.delete({ where: { id: view.id } }),
      ).rejects.toThrow();
      await expect(
        k.owner.radiologyReportView.update({ where: { id: view.id }, data: { viewKind: 'VIEW' } }),
      ).rejects.toThrow();
    });

    it('a scan cannot become REPORTED without a report on record', async () => {
      const id = await doneStudy();
      await expect(
        k.owner.radiologyStudy.update({
          where: { id },
          data: { status: 'REPORTED', reportedAt: new Date() },
        }),
      ).rejects.toThrow();
    });
  });
});
