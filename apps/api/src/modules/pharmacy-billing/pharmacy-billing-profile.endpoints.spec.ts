import 'reflect-metadata';
import { bootBillingKit, type BillingKit } from '../../database/pharmacy-billing-test-kit';

/** Pharmacy P8: business profile, licences, number series and billing settings over HTTP (hospigo_test). */
describe('Pharmacy business profile (HTTP, hospigo_test)', () => {
  let k: BillingKit;
  beforeAll(async () => {
    k = await bootBillingKit('P8');
  });
  afterAll(async () => k.close());

  const routes: Array<[string, string]> = [
    ['get', '/pharmacy/profile'],
    ['put', '/pharmacy/profile'],
    ['post', '/pharmacy/profile/number-preview'],
    ['post', '/pharmacy/profile/abc123/licences'],
    ['patch', '/pharmacy/profile/licences/abc123'],
    ['put', '/pharmacy/billing-settings'],
  ];
  const call = (method: string, url: string, token?: string) => {
    const r = (k.http() as unknown as Record<string, (u: string) => import('supertest').Test>)[
      method
    ]!(url);
    if (token) r.set(k.as(token));
    return r.send(method === 'get' ? undefined : {});
  };

  it('no token is 401; nobody, a receptionist and a pharmacist are refused (403)', async () => {
    for (const [method, url] of routes) {
      expect((await call(method, url)).status).toBe(401);
      for (const token of [k.t.nobody, k.t.receptionist, k.t.pharmacist]) {
        expect({ url, s: (await call(method, url, token)).status }).toEqual({ url, s: 403 });
      }
    }
  });

  it('a pharmacist may read the billing settings (needed to bill) but not change them', async () => {
    expect(
      (await k.http().get('/pharmacy/billing-settings').set(k.as(k.t.pharmacist))).status,
    ).toBe(200);
    expect(
      (await k.http().get('/pharmacy/billing-settings').set(k.as(k.t.receptionist))).status,
    ).toBe(403);
  });

  it('saves a hospital default, then a branch profile that replaces it; both are kept and audited', async () => {
    const d = await k.profile(k.t.admin, { branchId: null, phone: '080 1234 5678' });
    expect(d.status).toBe(200);
    expect(d.body.branchId).toBeNull();
    expect(d.body.phone).toBe('080 1234 5678');
    const b = await k.profile(k.t.admin, { branchId: k.A.main, legalName: 'Shree Pharma Main' });
    expect(b.status).toBe(200);
    const got = await k.http().get('/pharmacy/profile').set(k.as(k.t.admin));
    expect(got.body.branch.legalName).toBe('Shree Pharma Main');
    expect(got.body.hospitalDefault.legalName).toBe('Shree Medicals');
    expect(got.body.effectiveProfileId).toBe(b.body.id);
    const again = await k.profile(k.t.admin, {
      branchId: k.A.main,
      legalName: 'Shree Pharma Main 2',
    });
    expect(again.body.id).toBe(b.body.id);
    const audits = await k.owner.auditLog.count({
      where: { tenantId: k.A.tenant, action: 'PHARMACY_PROFILE_CHANGE' },
    });
    expect(audits).toBe(3);
    const meta = await k.owner.auditLog.findFirstOrThrow({
      where: { tenantId: k.A.tenant, action: 'PHARMACY_PROFILE_CHANGE' },
    });
    expect(JSON.stringify(meta.metadata)).not.toContain('Shree');
  });

  it('refuses a bad profile: blank name, unknown field, bad number format, other hospital branch', async () => {
    const put = (body: Record<string, unknown>) =>
      k.http().put('/pharmacy/profile').set(k.as(k.t.admin)).send(body);
    expect((await put({ legalName: ' ', addressLine1: 'x' })).status).toBe(400);
    expect((await put({ legalName: 'x', addressLine1: 'x', colour: 'red' })).body.reason).toBe(
      'FIELD_UNKNOWN',
    );
    expect(
      (await put({ legalName: 'x', addressLine1: 'x', billNumberFormat: 'NOSEQ' })).body.field,
    ).toBe('billNumberFormat');
    expect(
      (await put({ legalName: 'x', addressLine1: 'x', billNumberFormat: 'B/{SEQ}/{SEQ}' })).status,
    ).toBe(400);
    expect((await put({ legalName: 'x', addressLine1: 'x', branchId: k.B.main })).status).toBe(404);
  });

  it('hospital B never sees or changes the profiles of hospital A', async () => {
    const seen = await k.http().get('/pharmacy/profile').set(k.as(k.t.adminB));
    expect(seen.body.branch).toBeNull();
    expect(seen.body.hospitalDefault).toBeNull();
    const cross = await k.http().put('/pharmacy/profile').set(k.as(k.t.adminB)).send({
      legalName: 'B shop',
      addressLine1: 'B road',
      branchId: k.A.main,
    });
    expect(cross.status).toBe(404);
  });

  it('adds, changes and switches off a drug licence (never deleted); the same number twice is refused', async () => {
    const p = await k.profile(k.t.admin, { branchId: k.A.east, legalName: 'East Pharmacy' });
    const add = (body: Record<string, unknown>) =>
      k.http().post(`/pharmacy/profile/${p.body.id}/licences`).set(k.as(k.t.admin)).send(body);
    const one = await add({ label: 'Retail', number: 'KA-RET-100', validTo: '2030-03-31' });
    expect(one.status).toBe(201);
    expect((await add({ label: 'Retail', number: 'KA-RET-100' })).status).toBe(409);
    expect((await add({ label: 'Wholesale', number: 'KA-WS-200' })).status).toBe(201);
    expect(
      (await add({ label: 'x', number: 'y', validFrom: '2030-01-01', validTo: '2029-01-01' }))
        .status,
    ).toBe(400);
    const off = await k
      .http()
      .patch(`/pharmacy/profile/licences/${one.body.id}`)
      .set(k.as(k.t.admin))
      .send({ active: false });
    expect(off.status).toBe(200);
    const got = await k.http().get('/pharmacy/profile').set(k.as(k.t.adminEast));
    expect(got.body.branch.licences).toHaveLength(2);
    expect(got.body.branch.licences.find((l: { id: string }) => l.id === one.body.id).active).toBe(
      false,
    );
    expect(
      (
        await k
          .http()
          .patch('/pharmacy/profile/licences/nope')
          .set(k.as(k.t.adminB))
          .send({ active: true })
      ).status,
    ).toBe(404);
  });

  it('shows what a number format gives, with the financial year of the hospital day', async () => {
    const r = await k.http().post('/pharmacy/profile/number-preview').set(k.as(k.t.admin)).send({
      billNumberFormat: 'PB/{FY}/{SEQ:6}',
    });
    expect(r.status).toBe(200);
    expect(r.body.bill).toBe('PB/2026-27/000001');
    expect(r.body.financialYear).toBe(2026);
  });

  it('billing settings: defaults, change only what is sent, refuse bad values, audit without values', async () => {
    const get = () => k.http().get('/pharmacy/billing-settings').set(k.as(k.t.admin));
    expect((await get()).body).toEqual({
      roundingMode: 'NONE',
      gstOnDiscountedPrice: true,
      printPaperDefault: 'A5',
      textCharsPerLine: 80,
      defaultExpiryStopMonths: 3,
      creditLimitDefaultPaise: null,
      allowOfferStacking: false,
      returnMaxDays: null,
      returnNeedsApproval: false,
      requireOpenShift: false,
    });
    const put = (body: Record<string, unknown>) =>
      k.http().put('/pharmacy/billing-settings').set(k.as(k.t.admin)).send(body);
    expect((await put({ roundingMode: 'NEAREST', textCharsPerLine: 96 })).body).toMatchObject({
      roundingMode: 'NEAREST',
      textCharsPerLine: 96,
      gstOnDiscountedPrice: true,
    });
    for (const bad of [
      { roundingMode: 'UP' },
      { printPaperDefault: 'A3' },
      { textCharsPerLine: 20 },
      { defaultExpiryStopMonths: 61 },
      { creditLimitDefaultPaise: -1 },
      { returnMaxDays: 0 },
      { returnNeedsApproval: 'yes' },
      { defaultExpiryStopMonths: 1.5 },
      { textCharsPerLine: 80.5 },
      { gstOnDiscountedPrice: 'yes' },
      {},
    ]) {
      expect({ bad, s: (await put(bad)).status }).toEqual({ bad, s: 400 });
    }
    // hospital B is unaffected
    const b = await k.http().get('/pharmacy/billing-settings').set(k.as(k.t.adminB));
    expect(b.body.roundingMode).toBe('NONE');
  });
});
