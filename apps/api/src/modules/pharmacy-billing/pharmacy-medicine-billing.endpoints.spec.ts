import 'reflect-metadata';
import { addMonthsIso, isSellableBatch, stopCutoff } from './pharmacy-expiry-window';
import { bootBillingKit, type BillingKit } from '../../database/pharmacy-billing-test-kit';

describe('expiry stop window (pure)', () => {
  it('adds calendar months and never makes a date that does not exist', () => {
    expect(addMonthsIso('2026-08-31', 1)).toBe('2026-09-30');
    expect(addMonthsIso('2026-12-05', 3)).toBe('2027-03-05');
    expect(addMonthsIso('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonthsIso('2026-11-30', 15)).toBe('2028-02-29');
  });
  it('a batch inside the window cannot be sold; the day after it can; 0 months sells until the last day', () => {
    const today = '2026-12-05';
    expect(stopCutoff(today, 3)).toBe('2027-03-05');
    expect(isSellableBatch('2027-03-05', today, 3)).toBe(false);
    expect(isSellableBatch('2027-03-06', today, 3)).toBe(true);
    expect(isSellableBatch('2026-12-04', today, 0)).toBe(false);
    expect(isSellableBatch('2026-12-05', today, 0)).toBe(true);
  });
});

/** Pharmacy Part 9: GST and stop window on the medicine, bulk GST, alert lists (hospigo_test). */
describe('Pharmacy medicine billing settings (HTTP, hospigo_test)', () => {
  let k: BillingKit;
  let supplier: string;
  beforeAll(async () => {
    k = await bootBillingKit('P9');
    supplier = await k.supplier();
  });
  afterAll(async () => k.close());

  it('a medicine added without a GST rate has none (null, not 0); 0 is a real rate set on purpose', async () => {
    const none = await k.medicine({ gstRateBp: undefined });
    const noneRow = await k.http().get(`/pharmacy/medicines/${none.id}`).set(k.as(k.t.admin));
    expect(noneRow.body.gstRateBp).toBeNull();
    expect(noneRow.body.expiryStopMonths).toBeNull();
    const zero = await k.medicine({ gstRateBp: 0 });
    expect(
      (await k.http().get(`/pharmacy/medicines/${zero.id}`).set(k.as(k.t.admin))).body.gstRateBp,
    ).toBe(0);
    const set = await k.http().put(`/pharmacy/medicines/${none.id}`).set(k.as(k.t.admin)).send({
      gstRateBp: 1200,
      expiryStopMonths: 6,
    });
    expect(set.status).toBe(200);
    expect(set.body).toMatchObject({ gstRateBp: 1200, expiryStopMonths: 6 });
    const clear = await k
      .http()
      .put(`/pharmacy/medicines/${none.id}`)
      .set(k.as(k.t.admin))
      .send({ gstRateBp: null });
    expect(clear.body.gstRateBp).toBeNull();
  });

  it('refuses a GST or stop window that is out of range or not a whole number', async () => {
    const m = await k.medicine();
    for (const bad of [
      { gstRateBp: -1 },
      { gstRateBp: 10_001 },
      { gstRateBp: 12.5 },
      { gstRateBp: '12' },
      { expiryStopMonths: 61 },
      { expiryStopMonths: -1 },
    ]) {
      const r = await k.http().put(`/pharmacy/medicines/${m.id}`).set(k.as(k.t.admin)).send(bad);
      expect({ bad, s: r.status }).toEqual({ bad, s: 400 });
    }
  });

  it('a pharmacist cannot change GST (masters.write is an admin right)', async () => {
    const m = await k.medicine();
    expect(
      (
        await k
          .http()
          .put(`/pharmacy/medicines/${m.id}`)
          .set(k.as(k.t.pharmacist))
          .send({ gstRateBp: 500 })
      ).status,
    ).toBe(403);
    expect(
      (
        await k
          .http()
          .patch('/pharmacy/medicines-gst/bulk')
          .set(k.as(k.t.pharmacist))
          .send({ medicineIds: [m.id], gstRateBp: 500 })
      ).status,
    ).toBe(403);
  });

  it('lists the medicines missing GST, bulk-sets them, and the list shrinks; audit keeps counts only', async () => {
    const a = await k.medicine({ gstRateBp: undefined, name: 'Missing GST Alpha' });
    const b = await k.medicine({ gstRateBp: undefined, name: 'Missing GST Beta' });
    const list = await k
      .http()
      .get('/pharmacy/alerts/missing-gst')
      .set(k.as(k.t.admin))
      .query({ q: 'Missing GST' });
    expect(list.body.total).toBe(2);
    expect(list.body.items.map((i: { id: string }) => i.id).sort()).toEqual([a.id, b.id].sort());
    const bulk = await k
      .http()
      .patch('/pharmacy/medicines-gst/bulk')
      .set(k.as(k.t.admin))
      .send({
        medicineIds: [a.id, b.id],
        gstRateBp: 500,
      });
    expect(bulk.body).toEqual({ updated: 2 });
    expect(
      (
        await k
          .http()
          .get('/pharmacy/alerts/missing-gst')
          .set(k.as(k.t.admin))
          .query({ q: 'Missing GST' })
      ).body.total,
    ).toBe(0);
    const audit = await k.owner.auditLog.findFirstOrThrow({
      where: { tenantId: k.A.tenant, action: 'PHARMACY_GST_BULK' },
    });
    expect(audit.metadata).toEqual({ count: 2, gstRateBp: 500 });
  });

  it("bulk GST refuses unknown ids, another hospital's medicine, empty and huge lists, and a bad rate", async () => {
    const mine = await k.medicine();
    const other = await k.medicine({}, k.t.adminB);
    const put = (body: Record<string, unknown>) =>
      k.http().patch('/pharmacy/medicines-gst/bulk').set(k.as(k.t.admin)).send(body);
    expect((await put({ medicineIds: [mine.id, other.id], gstRateBp: 500 })).status).toBe(400);
    expect((await put({ medicineIds: [], gstRateBp: 500 })).status).toBe(400);
    expect(
      (await put({ medicineIds: Array.from({ length: 501 }, (_, i) => `id${i}`), gstRateBp: 500 }))
        .status,
    ).toBe(400);
    expect((await put({ medicineIds: [mine.id], gstRateBp: -5 })).status).toBe(400);
    expect((await put({ medicineIds: [mine.id], gstRateBp: null })).status).toBe(400);
    // the other hospital's medicine is untouched
    expect(
      (await k.http().get(`/pharmacy/medicines/${other.id}`).set(k.as(k.t.adminB))).body.gstRateBp,
    ).toBe(1200);
  });

  it('low stock lists medicines at or below the reorder level, worst first, branch by branch', async () => {
    const low = await k.medicine({ reorderLevel: 100, name: 'Low stock one' });
    await k.receive(low.id, supplier, { enteredQuantity: 5 }); // 50 units, below 100
    const fine = await k.medicine({ reorderLevel: 20, name: 'Fine stock one' });
    await k.receive(fine.id, supplier, { enteredQuantity: 10 }); // 100 units
    const empty = await k.medicine({ reorderLevel: 5, name: 'Empty stock one' });
    const r = await k.http().get('/pharmacy/alerts/low-stock').set(k.as(k.t.admin));
    const ids = r.body.items.map((i: { id: string }) => i.id);
    expect(ids).toContain(low.id);
    expect(ids).toContain(empty.id);
    expect(ids).not.toContain(fine.id);
    expect(ids.indexOf(empty.id)).toBeLessThan(ids.indexOf(low.id));
    // the other branch of the same hospital holds no stock of 'low': it shows with 0 sellable
    const east = await k.http().get('/pharmacy/alerts/low-stock').set(k.as(k.t.adminEast));
    expect(east.body.items.find((i: { id: string }) => i.id === low.id).sellableUnits).toBe(0);
    // an inactive medicine never shows
    await k
      .http()
      .put(`/pharmacy/medicines/${empty.id}`)
      .set(k.as(k.t.admin))
      .send({ active: false });
    const again = await k.http().get('/pharmacy/alerts/low-stock').set(k.as(k.t.admin));
    expect(again.body.items.map((i: { id: string }) => i.id)).not.toContain(empty.id);
  });

  it('near expiry lists batches with stock inside the soon-days, earliest first; far batches and empty ones stay out', async () => {
    const m = await k.medicine({ name: 'Expiry list one' });
    const soon = await k.receive(m.id, supplier, { expiry: '01/2027', batchNumber: 'SOON1' });
    expect(soon.status).toBe(201);
    await k.receive(m.id, supplier, { expiry: '12/2031', batchNumber: 'FAR1' });
    const r = await k.http().get('/pharmacy/alerts/near-expiry').set(k.as(k.t.admin));
    const rows = r.body.items.filter((i: { medicineId: string }) => i.medicineId === m.id);
    expect(rows.map((x: { batchNumber: string }) => x.batchNumber)).toEqual(['SOON1']);
    expect(rows[0].expiryDate).toBe('2027-01-31');
    expect(rows[0].daysLeft).toBe(57);
    expect(r.body.soonDays).toBe(90);
  });

  it('the alert lists need the right permission and hospital B sees none of hospital A', async () => {
    for (const [url, token, status] of [
      ['/pharmacy/alerts/low-stock', k.t.receptionist, 403],
      ['/pharmacy/alerts/near-expiry', k.t.nobody, 403],
      ['/pharmacy/alerts/missing-gst', k.t.receptionist, 403],
      ['/pharmacy/alerts/missing-gst', k.t.pharmacist, 200],
      ['/pharmacy/alerts/near-expiry', k.t.pharmacist, 200],
    ] as const) {
      expect({ url, s: (await k.http().get(url).set(k.as(token))).status }).toEqual({
        url,
        s: status,
      });
    }
    const b = await k.http().get('/pharmacy/alerts/near-expiry').set(k.as(k.t.adminB));
    expect(b.body.total).toBe(0);
  });
});
