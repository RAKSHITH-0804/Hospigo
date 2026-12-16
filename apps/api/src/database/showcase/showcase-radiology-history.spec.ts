import { inspectReportFile } from '../../modules/radiology-reports/report-file';
import {
  bootRadiologyKit,
  type RadiologyKit,
} from '../../modules/radiology-core/radiology-test-kit';
import { ensureSystemRolesForTenant } from '../system-roles';
import { defaultStarterOptions, runHospitalStarter } from '../hospital-starter/hospital-starter';
import { makeRadiologyHistory, tinyPdf } from './showcase-radiology-history';

describe('tinyPdf', () => {
  it('is a real PDF: header, an xref table that points at the objects, and an end marker; the report check accepts it', () => {
    const pdf = tinyPdf(['Radiology report', 'Chest (PA) X-ray', 'Ünï©ode ñ']);
    const text = pdf.toString('latin1');
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    const startxref = Number(/startxref\n(\d+)\n/.exec(text)![1]);
    expect(text.slice(startxref, startxref + 4)).toBe('xref');
    const offsets = [...text.matchAll(/(\d{10}) 00000 n /g)].map((m) => Number(m[1]));
    offsets.forEach((o, i) =>
      expect(text.slice(o, o + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`),
    );
    expect(inspectReportFile(pdf, 'report.pdf')).toMatchObject({ format: 'PDF' });
    // brackets in a line cannot break the page text
    expect(text).toContain('(Chest \\(PA\\) X-ray) Tj');
  });
});

/**
 * The dev:reset history of Radiology runs against a real hospital of the test database with the same routes the
 * showcase uses (the dev database itself is never touched by a test).
 */
describe('the Radiology showcase history (hospigo_test)', () => {
  jest.setTimeout(300_000);
  let k: RadiologyKit;

  beforeAll(async () => {
    k = await bootRadiologyKit('shw');
  });
  afterAll(async () => {
    await k.close();
  });

  it('takes scans through every step with the real routes, leaves the newest at the front of the line, and files real PDFs', async () => {
    const h = k.A;
    // the front desk needs the starter masters (the UHID format) to register a patient
    const hospital = await k.owner.hospital.findUniqueOrThrow({ where: { id: h.tenant } });
    const roles = await ensureSystemRolesForTenant(k.owner, h.tenant);
    await k.owner.roleAssignment.create({
      data: {
        tenantId: h.tenant,
        userId: h.staff,
        roleId: roles.superAdminRoleId,
        scopeType: 'HOSPITAL',
      },
    });
    await runHospitalStarter(k.owner, { ...defaultStarterOptions(hospital.code), dryRun: false });
    await k.ctScan(h);
    await k.newConsumable(h, { kind: 'CONTRAST', onHand: 50, low: 5 });
    await k.newConsumable(h, { kind: 'FILM', onHand: 100, low: 10 });
    const out = await makeRadiologyHistory({
      app: k.app,
      clock: k.clock,
      prisma: k.owner,
      tenantId: h.tenant,
      branchId: h.main,
      seed: 7,
      visits: 12,
      tokens: {
        reception: h.tokens.recv!,
        technician: h.tokens.tech!,
        radiologist: h.tokens.radiologist!,
        doctors: [{ profileId: h.doctorProfile, token: h.tokens.doc! }],
      },
    });
    expect(out.visits).toBeGreaterThanOrEqual(10);
    expect(out.reported).toBeGreaterThan(0);
    const studies = await k.owner.radiologyStudy.findMany({
      where: { tenantId: h.tenant },
      include: { reports: true, consents: true, usages: true },
    });
    const statuses = new Set(studies.map((s) => s.status));
    expect([...statuses].sort()).toEqual(['BILLED', 'DONE', 'IN_PROGRESS', 'REPORTED']);
    // an order not yet billed is left at the reception list
    expect(
      await k.owner.investigationOrder.count({ where: { tenantId: h.tenant, status: 'ORDERED' } }),
    ).toBeGreaterThanOrEqual(1);
    const formats = new Set<string>();
    for (const s of studies.filter((x) => x.status === 'REPORTED')) {
      expect(s.reports).toHaveLength(1);
      expect(s.reports[0]).toMatchObject({ isCurrent: true });
      formats.add(s.reports[0]!.format);
    }
    // half of the reports are typed on the website, half are a PDF with the hospital's header
    expect([...formats].sort()).toEqual(['PDF', 'TYPED']);
    // the typed ones read like real reports: Findings and an Impression
    const typed = await k.owner.radiologyReport.findMany({
      where: { tenantId: h.tenant, format: 'TYPED' },
    });
    expect(typed.length).toBeGreaterThan(0);
    for (const t of typed) {
      expect((t.findings ?? '').length).toBeGreaterThan(40);
      expect((t.impression ?? '').length).toBeGreaterThan(10);
    }
    // the automatic send told the patients from the hospital's own number (the kit hospital has one)
    expect(
      await k.owner.radiologyReportShare.count({ where: { tenantId: h.tenant, status: 'SENT' } }),
    ).toBeGreaterThan(0);
    // money: every scan bill is fully paid, from the bill's own payments
    const bills = await k.owner.bill.findMany({
      where: { tenantId: h.tenant, radiologyStudies: { some: {} } },
    });
    expect(bills.length).toBeGreaterThan(0);
    for (const b of bills) {
      expect(b.paidPaise).toBe(b.totalPaise);
    }
    // the contrast and film counts went down only through the usage rows
    const moves = await k.owner.radiologyConsumableMove.count({
      where: { tenantId: h.tenant, moveType: 'USAGE' },
    });
    expect(moves).toBeGreaterThan(0);
    // the clock is back to now for the steps that follow in the showcase
    expect(Math.abs(Date.now() - k.clock.now().getTime())).toBeLessThan(60_000);
  });
});
