import 'reflect-metadata';
import { bootBillingKit, type BillingKit } from '../../database/pharmacy-billing-test-kit';

const WINDOW = { validFrom: '2026-12-01T00:00:00Z', validTo: '2026-12-31T00:00:00Z' };

/** Pharmacy Part 13: ad-hoc discounts and offers over HTTP (hospigo_test). */
describe('Pharmacy discounts and offers (HTTP, hospigo_test)', () => {
  let k: BillingKit;
  let supplier: string;
  let seq = 0;
  const key = () => `dc-${k.stamp}-${(seq += 1)}-key`;
  const strips = (m: { id: string }, quantity = 1, over: Record<string, unknown> = {}) => ({
    medicineId: m.id,
    unit: 'STRIP',
    quantity,
    ...over,
  });
  const quote = (token: string, body: Record<string, unknown>) =>
    k.http().post('/pharmacy/sales/quote').set(k.as(token)).send(body);
  const sell = (token: string, body: Record<string, unknown>) =>
    k.http().post('/pharmacy/sales').set(k.as(token)).set('Idempotency-Key', key()).send(body);
  const cash = (amountPaise: number) => [{ paymentModeId: k.modes.cash, amountPaise }];
  const offer = (body: Record<string, unknown>, token = k.t.admin) =>
    k
      .http()
      .post('/pharmacy/offers')
      .set(k.as(token))
      .send({ name: `Offer ${k.tag()}`, kind: 'PERCENT', value: 1000, ...WINDOW, ...body });
  const stocked = async (med: Record<string, unknown> = {}, packs = 20) => {
    const m = await k.medicine(med);
    await k.receive(m.id, supplier, { enteredQuantity: packs });
    return m;
  };

  beforeAll(async () => {
    k = await bootBillingKit('P13');
    supplier = await k.supplier();
    expect((await k.profile()).status).toBe(200);
  });
  afterAll(async () => k.close());
  afterEach(async () => {
    await k.owner.pharmacyOffer.updateMany({
      where: { tenantId: k.A.tenant },
      data: { active: false },
    });
    await k
      .http()
      .put('/pharmacy/billing-settings')
      .set(k.as(k.t.admin))
      .send({ allowOfferStacking: false, gstOnDiscountedPrice: true })
      .catch(() => undefined);
  });

  describe('managing offers', () => {
    it('an admin creates, reads, changes and switches off offers; never deleted; the pharmacist cannot', async () => {
      const m = await stocked();
      const made = await offer({
        name: 'Festival 10%',
        appliesTo: 'ITEMS',
        medicineIds: [m.id],
        maxUses: 5,
        minBillPaise: 5_000,
      });
      expect(made.status).toBe(201);
      expect(made.body).toMatchObject({
        kind: 'PERCENT',
        value: 1000,
        appliesTo: 'ITEMS',
        medicineIds: [m.id],
        maxUses: 5,
        uses: 0,
        active: true,
      });
      const id = made.body.id as string;
      expect((await k.http().get(`/pharmacy/offers/${id}`).set(k.as(k.t.admin))).body.name).toBe(
        'Festival 10%',
      );
      const put = (body: Record<string, unknown>) =>
        k
          .http()
          .put(`/pharmacy/offers/${id}`)
          .set(k.as(k.t.admin))
          .send({
            name: 'Festival',
            kind: 'PERCENT',
            value: 1500,
            ...WINDOW,
            appliesTo: 'ALL',
            ...body,
          });
      expect((await put({ active: false })).body).toMatchObject({
        value: 1500,
        appliesTo: 'ALL',
        medicineIds: [],
        active: false,
      });
      expect(
        (
          await k.http().get('/pharmacy/offers').set(k.as(k.t.admin)).query({ active: 'no' })
        ).body.items.some((o: { id: string }) => o.id === id),
      ).toBe(true);
      for (const token of [k.t.pharmacist, k.t.receptionist, k.t.nobody]) {
        expect((await k.http().get('/pharmacy/offers').set(k.as(token))).status).toBe(403);
        expect((await offer({}, token)).status).toBe(403);
      }
      expect((await k.http().get(`/pharmacy/offers/${id}`).set(k.as(k.t.adminB))).status).toBe(404);
      expect((await k.http().get('/pharmacy/offers').set(k.as(k.t.adminB))).body.total).toBe(0);
    });

    it('refuses bad offers: percent over 100, dates reversed, coupon rules, targets, unknown medicine, duplicate coupon', async () => {
      const bad = async (body: Record<string, unknown>) => (await offer(body)).status;
      expect(await bad({ value: 10_001 })).toBe(400);
      expect(await bad({ value: 0 })).toBe(400);
      expect(await bad({ kind: 'AMOUNT', value: 0 })).toBe(400);
      expect(
        await bad({ validFrom: '2026-12-31T00:00:00Z', validTo: '2026-12-01T00:00:00Z' }),
      ).toBe(400);
      expect(await bad({ validFrom: '2026-12-01' })).toBe(400);
      expect(await bad({ mode: 'COUPON' })).toBe(400);
      expect(await bad({ mode: 'COUPON', couponCode: 'a b' })).toBe(400);
      expect(await bad({ couponCode: 'ABC123' })).toBe(400);
      expect(await bad({ appliesTo: 'ITEMS' })).toBe(400);
      expect(await bad({ appliesTo: 'ITEMS', medicineIds: ['nope'] })).toBe(400);
      expect(await bad({ appliesTo: 'CATEGORIES' })).toBe(400);
      expect(await bad({ medicineIds: ['x1'] })).toBe(400);
      expect(await bad({ maxUses: 0 })).toBe(400);
      expect(await bad({ colour: 'red' })).toBe(400);
      const code = `DUP${k.tag()}`;
      expect((await offer({ mode: 'COUPON', couponCode: code })).status).toBe(201);
      expect((await offer({ mode: 'COUPON', couponCode: code.toLowerCase() })).body.reason).toBe(
        'COUPON_EXISTS',
      );
      const other = await k.medicine({}, k.t.adminB);
      expect((await offer({ appliesTo: 'ITEMS', medicineIds: [other.id] })).body.reason).toBe(
        'IDS_UNKNOWN',
      );
    });
  });

  describe('offers on a bill', () => {
    it('an automatic percent offer takes its share off before GST; the bill, line and redemption agree', async () => {
      const m = await stocked();
      const o = await offer({ name: 'Ten percent' });
      const q = await quote(k.t.pharmacist, { lines: [strips(m, 2)] });
      expect(q.body.offer).toMatchObject({
        id: o.body.id,
        name: 'Ten percent',
        discountPaise: 2_000,
      });
      expect(q.body.lines[0]).toMatchObject({
        amountPaise: 20_000,
        discountPaise: 2_000,
        offerId: o.body.id,
        lineTotalPaise: 18_000,
      });
      expect(q.body.totals).toMatchObject({
        totalPaise: 18_000,
        discountPaise: 2_000,
        mrpTotalPaise: 20_000,
      });
      expect(q.body.totals.taxablePaise + q.body.totals.gstPaise).toBe(18_000);
      expect(q.body.lines[0].gstPaise).toBe(1_929); // 12% inside 180.00
      const s = await sell(k.t.pharmacist, {
        customer: { name: 'A B', phone: '9111100001' },
        lines: [strips(m, 2)],
        payments: cash(18_000),
      });
      expect(s.status).toBe(201);
      expect(s.body).toMatchObject({
        totalPaise: 18_000,
        discountPaise: 2_000,
        paymentStatus: 'PAID',
      });
      const red = await k.owner.pharmacyOfferRedemption.findFirstOrThrow({
        where: { saleId: s.body.id },
      });
      expect(red).toMatchObject({ offerId: o.body.id, discountPaise: 2_000 });
      expect(
        (await k.http().get(`/pharmacy/offers/${o.body.id}`).set(k.as(k.t.admin))).body,
      ).toMatchObject({ uses: 1, discountGivenPaise: 2_000 });
      // overpaying the old price is refused: the bill is the discounted one
      const old = await sell(k.t.pharmacist, { lines: [strips(m, 2)], payments: cash(20_000) });
      expect([old.status, old.body.reason]).toEqual([400, 'PAYMENT_EXCEEDS_TOTAL']);
    });

    it('GST on the full price (setting off) keeps the GST of the undiscounted price', async () => {
      const m = await stocked();
      await offer({});
      await k
        .http()
        .put('/pharmacy/billing-settings')
        .set(k.as(k.t.admin))
        .send({ gstOnDiscountedPrice: false });
      const q = await quote(k.t.pharmacist, { lines: [strips(m, 1)] });
      expect(q.body.lines[0]).toMatchObject({
        lineTotalPaise: 9_000,
        gstPaise: 1_071,
        ratePaise: 7_929,
      });
    });

    it('an amount offer is spread over the eligible lines to the paisa; targeted offers touch only their items and forms', async () => {
      const a = await stocked({ name: 'Alpha tab', form: 'Tablet' });
      const b = await stocked({ name: 'Beta syr', form: 'Syrup', unitsPerPack: 1 });
      const c = await stocked({ name: 'Gamma tab', form: 'tablet' });
      const o = await offer({
        kind: 'AMOUNT',
        value: 1_001,
        appliesTo: 'CATEGORIES',
        categories: ['TABLET'],
      });
      const q = await quote(k.t.pharmacist, { lines: [strips(a, 1), strips(b, 1), strips(c, 2)] });
      const d = q.body.lines.map((l: { discountPaise: number }) => l.discountPaise);
      expect(d[1]).toBe(0);
      expect(d[0] + d[2]).toBe(1_001);
      expect(d[0]).toBeLessThanOrEqual(10_000);
      expect(q.body.offer).toMatchObject({ id: o.body.id, discountPaise: 1_001 });
      const items = await offer({
        kind: 'AMOUNT',
        value: 300,
        appliesTo: 'ITEMS',
        medicineIds: [b.id],
        name: 'Syrup only',
      });
      const q2 = await quote(k.t.pharmacist, { lines: [strips(a, 1), strips(b, 1)] });
      // the better of the two applies (1001 over tablets beats 300 on the syrup)
      expect(q2.body.offer.id).toBe(o.body.id);
      await k
        .http()
        .put(`/pharmacy/offers/${o.body.id}`)
        .set(k.as(k.t.admin))
        .send({
          name: 'Off',
          kind: 'AMOUNT',
          value: 1_001,
          ...WINDOW,
          appliesTo: 'CATEGORIES',
          categories: ['TABLET'],
          active: false,
        });
      const q3 = await quote(k.t.pharmacist, { lines: [strips(a, 1), strips(b, 1)] });
      expect(q3.body.offer.id).toBe(items.body.id);
      expect(q3.body.lines.map((l: { discountPaise: number }) => l.discountPaise)).toEqual([
        0, 300,
      ]);
    });

    it('an offer outside its dates, switched off, or below its minimum bill does not apply', async () => {
      const m = await stocked();
      await offer({
        name: 'Past',
        validFrom: '2026-01-01T00:00:00Z',
        validTo: '2026-02-01T00:00:00Z',
      });
      await offer({
        name: 'Future',
        validFrom: '2027-01-01T00:00:00Z',
        validTo: '2027-02-01T00:00:00Z',
      });
      await offer({ name: 'Off', active: false });
      await offer({ name: 'Big bills only', minBillPaise: 50_000 });
      expect((await quote(k.t.pharmacist, { lines: [strips(m, 1)] })).body.offer).toBeNull();
      expect((await quote(k.t.pharmacist, { lines: [strips(m, 5)] })).body.offer.name).toBe(
        'Big bills only',
      );
    });

    it('a coupon applies only when shown, needs the right, and wrong or used-up coupons are refused clearly', async () => {
      const m = await stocked();
      const code = `SAVE${k.tag()}`;
      await offer({ mode: 'COUPON', couponCode: code, value: 2000, maxUses: 1 });
      expect((await quote(k.t.pharmacist, { lines: [strips(m, 1)] })).body.offer).toBeNull();
      const q = await quote(k.t.pharmacist, {
        lines: [strips(m, 1)],
        couponCode: code.toLowerCase(),
      });
      expect(q.body.offer.discountPaise).toBe(2_000);
      const bad = await quote(k.t.pharmacist, { lines: [strips(m, 1)], couponCode: 'NOPE123' });
      expect([bad.status, bad.body.reason]).toEqual([409, 'COUPON_INVALID']);
      const limited = await k.limitedSeller();
      const denied = await quote(limited, { lines: [strips(m, 1)], couponCode: code });
      expect([denied.status, denied.body.reason]).toEqual([409, 'OFFER_RIGHT_MISSING']);
      expect(
        (
          await sell(k.t.pharmacist, {
            lines: [strips(m, 1)],
            couponCode: code,
            payments: cash(8_000),
          })
        ).status,
      ).toBe(201);
      const used = await quote(k.t.pharmacist, { lines: [strips(m, 1)], couponCode: code });
      expect([used.status, used.body.reason]).toEqual([409, 'COUPON_USED_UP']);
    });

    it('the limit of one use is shared by two bills at the same moment: one gets the offer, the other is refused', async () => {
      const m = await stocked();
      const code = `RACE${k.tag()}`;
      const raced = await offer({ mode: 'COUPON', couponCode: code, maxUses: 1 });
      const body = { lines: [strips(m, 1)], couponCode: code, payments: cash(9_000) };
      const [x, y] = await Promise.all([sell(k.t.pharmacist, body), sell(k.t.admin, body)]);
      expect([x.status, y.status].sort()).toEqual([201, 409]);
      expect(
        await k.owner.pharmacyOfferRedemption.count({
          where: { tenantId: k.A.tenant, offerId: raced.body.id },
        }),
      ).toBe(1);
    });

    it("a per-customer limit counts the customer's own bills and needs a known customer", async () => {
      const m = await stocked();
      const code = `ONCE${k.tag()}`;
      await offer({ mode: 'COUPON', couponCode: code, maxPerCustomer: 1 });
      const anon = await quote(k.t.pharmacist, { lines: [strips(m, 1)], couponCode: code });
      expect([anon.status, anon.body.reason]).toEqual([409, 'COUPON_NEEDS_CUSTOMER']);
      const cust = (
        await sell(k.t.pharmacist, {
          customer: { name: 'Once', phone: '9222200002' },
          lines: [strips(m, 1)],
          payments: cash(10_000),
        })
      ).body.customerId as string;
      const first = await sell(k.t.pharmacist, {
        customer: { id: cust },
        lines: [strips(m, 1)],
        couponCode: code,
        payments: cash(9_000),
      });
      expect(first.status).toBe(201);
      const second = await sell(k.t.pharmacist, {
        customer: { id: cust },
        lines: [strips(m, 1)],
        couponCode: code,
        payments: cash(9_000),
      });
      expect([second.status, second.body.reason]).toEqual([409, 'COUPON_USED_UP_FOR_CUSTOMER']);
    });

    it('a person without the offer right gets no automatic offer', async () => {
      const m = await stocked();
      await offer({});
      const limited = await k.limitedSeller();
      const q = await quote(limited, { lines: [strips(m, 1)] });
      expect(q.body.offer).toBeNull();
      expect(q.body.totals.totalPaise).toBe(10_000);
    });

    it('an offer that was used cannot change its value or items, only its name, dates, limits and on/off', async () => {
      const m = await stocked();
      const o = await offer({});
      await sell(k.t.pharmacist, { lines: [strips(m, 1)], payments: cash(9_000) });
      const put = (body: Record<string, unknown>) =>
        k
          .http()
          .put(`/pharmacy/offers/${o.body.id}`)
          .set(k.as(k.t.admin))
          .send({ name: 'Renamed', kind: 'PERCENT', value: 1000, ...WINDOW, ...body });
      expect((await put({ value: 2000 })).body.reason).toBe('OFFER_IN_USE');
      expect((await put({ kind: 'AMOUNT' })).body.reason).toBe('OFFER_IN_USE');
      expect((await put({ maxUses: 100, active: false })).status).toBe(200);
    });
  });

  describe('ad-hoc discounts', () => {
    it('need the discount right and a reason; a pharmacist cannot give one, an admin can; the reason is kept on the line', async () => {
      const m = await stocked();
      const line = (over: Record<string, unknown>) => [strips(m, 2, over)];
      const body = (over: Record<string, unknown>) => ({
        lines: line(over),
        payments: cash(19_000),
      });
      const denied = await sell(
        k.t.pharmacist,
        body({ discountPaise: 1_000, discountReason: 'Regular customer' }),
      );
      expect([denied.status, denied.body.reason]).toEqual([409, 'DISCOUNT_NOT_ALLOWED']);
      const noReason = await k
        .http()
        .post('/pharmacy/sales/quote')
        .set(k.as(k.t.admin))
        .send({ lines: line({ discountPaise: 1_000 }) });
      expect([noReason.status, noReason.body.reason]).toEqual([400, 'REASON_REQUIRED']);
      const tooMuch = await quote(k.t.admin, {
        lines: line({ discountPaise: 20_001, discountReason: 'x' }),
      });
      expect([tooMuch.status, tooMuch.body.reason]).toEqual([400, 'DISCOUNT_TOO_LARGE']);
      const ok = await sell(
        k.t.admin,
        body({ discountPaise: 1_000, discountReason: 'Regular customer' }),
      );
      expect(ok.status).toBe(201);
      expect(ok.body.lines[0]).toMatchObject({
        discountPaise: 1_000,
        discountReason: 'Regular customer',
        lineTotalPaise: 19_000,
      });
      expect(ok.body).toMatchObject({ discountPaise: 1_000, totalPaise: 19_000 });
    });

    it('a bill discount is spread over the lines, to the paisa, and a free line cannot go negative', async () => {
      const a = await stocked();
      const b = await stocked({ unitsPerPack: 3 });
      const q = await quote(k.t.admin, {
        lines: [strips(a, 1), strips(b, 1)],
        billDiscount: { amountPaise: 1_501, reason: 'Hospital staff' },
      });
      expect(
        q.body.lines.reduce((n: number, l: { discountPaise: number }) => n + l.discountPaise, 0),
      ).toBe(1_501);
      expect(q.body.totals).toMatchObject({ discountPaise: 1_501, totalPaise: 20_000 - 1_501 });
      const all = await quote(k.t.admin, {
        lines: [strips(a, 1), strips(b, 1)],
        billDiscount: { amountPaise: 20_000, reason: 'Free' },
      });
      expect(all.body.totals.totalPaise).toBe(0);
      expect(
        (
          await quote(k.t.admin, {
            lines: [strips(a, 1)],
            billDiscount: { amountPaise: 10_001, reason: 'x' },
          })
        ).body.reason,
      ).toBe('DISCOUNT_TOO_LARGE');
      const zero = await sell(k.t.admin, {
        lines: [strips(a, 1)],
        billDiscount: { amountPaise: 10_000, reason: 'Goodwill' },
        payments: [],
      });
      expect(zero.status).toBe(201);
      expect(zero.body).toMatchObject({ totalPaise: 0, paymentStatus: 'PAID' });
    });

    it('on top of an offer only when the stacking setting allows it', async () => {
      const m = await stocked();
      await offer({});
      const body = { lines: [strips(m, 1)], billDiscount: { amountPaise: 500, reason: 'Loyal' } };
      const refused = await quote(k.t.admin, body);
      expect([refused.status, refused.body.reason]).toEqual([409, 'OFFER_STACKING_NOT_ALLOWED']);
      await k
        .http()
        .put('/pharmacy/billing-settings')
        .set(k.as(k.t.admin))
        .send({ allowOfferStacking: true });
      const ok = await quote(k.t.admin, body);
      expect(ok.body.totals).toMatchObject({ discountPaise: 1_500, totalPaise: 8_500 });
    });
  });
});
