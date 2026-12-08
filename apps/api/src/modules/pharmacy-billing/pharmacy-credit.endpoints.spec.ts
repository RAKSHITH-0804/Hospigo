import 'reflect-metadata';
import ExcelJS from 'exceljs';
import { bootBillingKit, type BillingKit } from '../../database/pharmacy-billing-test-kit';

/** Pharmacy Part 12: customers, credit and dues over HTTP (hospigo_test). */
describe('Pharmacy credit and dues (HTTP, hospigo_test)', () => {
  let k: BillingKit;
  let supplier: string;
  let seq = 0;
  const key = () => `cr-${k.stamp}-${(seq += 1)}-key`;
  const post = (token: string, url: string, body: Record<string, unknown>, idem?: string) => {
    const r = k.http().post(url).set(k.as(token));
    if (idem) r.set('Idempotency-Key', idem);
    return r.send(body);
  };
  const newCustomer = (body: Record<string, unknown>, token = k.t.admin) =>
    post(token, '/pharmacy/customers', body);
  const staffCustomer = async (over: Record<string, unknown> = {}) => {
    // a fresh staff member each time (one customer per staff user)
    const person = await k.newStaff();
    return newCustomer({
      name: `Sister ${k.tag()}`,
      customerType: 'STAFF',
      staffUserId: person.id,
      creditAllowed: true,
      ...over,
    });
  };
  /** A bill of `strips` strips (100.00 each) with `paid` paid now. */
  const sellOnCredit = async (
    customerId: string,
    strips: number,
    paid = 0,
    token = k.t.pharmacist,
  ) => {
    const m = await k.medicine();
    await k.receive(m.id, supplier, { enteredQuantity: strips + 1 });
    return post(
      token,
      '/pharmacy/sales',
      {
        customer: { id: customerId },
        lines: [{ medicineId: m.id, unit: 'STRIP', quantity: strips }],
        payments: paid > 0 ? [{ paymentModeId: k.modes.cash, amountPaise: paid }] : [],
      },
      key(),
    );
  };

  beforeAll(async () => {
    k = await bootBillingKit('P12');
    supplier = await k.supplier();
    expect((await k.profile()).status).toBe(200);
  });
  afterAll(async () => k.close());

  describe('customers', () => {
    it('the staff search gives name and code only, for pharmacy.customers.write, without the staff-list right', async () => {
      const person = await k.newStaff();
      const row = await k.owner.user.update({
        where: { id: person.id },
        data: { displayName: `Anita Rao ${k.tag()}` },
      });
      const find = (q: string, token = k.t.admin) =>
        k.http().get('/pharmacy/customers/staff-search').query({ q }).set(k.as(token));
      const byName = await find(row.displayName);
      expect(byName.status).toBe(200);
      expect(byName.body.items).toEqual([{ id: person.id, name: row.displayName, code: row.code }]);
      expect((await find(row.code.toLowerCase())).body.items).toHaveLength(1);
      expect((await find('a')).body.items).toEqual([]);
      // nothing but id, name and code is ever shown
      expect(Object.keys(byName.body.items[0]).sort()).toEqual(['code', 'id', 'name']);
      // a pharmacist (read only) and a receptionist are refused; hospital B and another branch do not see the person
      expect((await find(row.displayName, k.t.pharmacist)).status).toBe(403);
      expect((await find(row.displayName, k.t.receptionist)).status).toBe(403);
      expect((await find(row.displayName, k.t.adminB)).body.items).toEqual([]);
      expect((await find(row.displayName, k.t.adminEast)).body.items).toEqual([]);
      // a switched-off person is not offered
      await k.owner.user.update({ where: { id: person.id }, data: { isActive: false } });
      expect((await find(row.displayName)).body.items).toEqual([]);
    });

    it('an admin adds staff, IPD, OPD and walk-in customers; credit only for staff and IPD', async () => {
      const staff = await staffCustomer({ creditLimitPaise: 50_000 });
      expect(staff.status).toBe(201);
      expect(staff.body).toMatchObject({
        customerType: 'STAFF',
        creditAllowed: true,
        effectiveCreditLimitPaise: 50_000,
        outstandingPaise: 0,
      });
      const ipd = await newCustomer({
        name: 'Mr Gowda (bed 12)',
        customerType: 'IPD',
        ipdRef: 'ADM-2026-77',
        creditAllowed: true,
      });
      expect(ipd.status).toBe(201);
      expect(ipd.body.ipdRef).toBe('ADM-2026-77');
      const rx = await k.rx({ lines: 1 });
      const opd = await newCustomer({
        name: rx.name,
        customerType: 'OPD_PATIENT',
        patientId: rx.patientId,
      });
      expect(opd.status).toBe(201);
      expect(opd.body.creditAllowed).toBe(false);
      const walk = await newCustomer({
        name: 'Walk In',
        customerType: 'WALK_IN',
        phone: '9000011111',
      });
      expect(walk.status).toBe(201);
      // credit for an OPD patient or a walk-in is refused, at creation and later
      expect(
        (
          await newCustomer({
            name: 'x',
            customerType: 'WALK_IN',
            phone: '9000022222',
            creditAllowed: true,
          })
        ).body.reason,
      ).toBe('CREDIT_TYPE_NOT_ALLOWED');
      const patch = (id: string, body: Record<string, unknown>) =>
        k.http().patch(`/pharmacy/customers/${id}`).set(k.as(k.t.admin)).send(body);
      expect((await patch(opd.body.id, { creditAllowed: true })).status).toBe(409);
      expect((await patch(walk.body.id, { creditLimitPaise: 100 })).status).toBe(409);
      expect(
        (await patch(staff.body.id, { creditLimitPaise: 70_000, name: 'Sister Anita' })).body,
      ).toMatchObject({ creditLimitPaise: 70_000, name: 'Sister Anita' });
      expect(
        (await patch(staff.body.id, { creditAllowed: false })).body.effectiveCreditLimitPaise,
      ).toBeNull();
      expect((await patch(staff.body.id, { active: false })).body.active).toBe(false);
      expect((await patch(staff.body.id, {})).status).toBe(400);
      expect((await patch(staff.body.id, { customerType: 'WALK_IN' })).status).toBe(400);
      // IPD needs its reference
      expect((await newCustomer({ name: 'x', customerType: 'IPD' })).body.reason).toBe(
        'IPD_REF_REQUIRED',
      );
    });

    it('refuses: unknown or inactive staff, a staff member twice, another hospital, a pharmacist writing', async () => {
      const staff = await staffCustomer();
      expect(staff.status).toBe(201);
      const again = await newCustomer({
        name: 'dup',
        customerType: 'STAFF',
        staffUserId: staff.body.staffUserId,
      });
      expect([again.status, again.body.reason]).toEqual([409, 'CUSTOMER_EXISTS']);
      expect(
        (await newCustomer({ name: 'x', customerType: 'STAFF', staffUserId: 'nope' })).body.reason,
      ).toBe('STAFF_NOT_FOUND');
      const off = await k.newStaff();
      await k.owner.user.update({ where: { id: off.id }, data: { isActive: false } });
      expect(
        (await newCustomer({ name: 'x', customerType: 'STAFF', staffUserId: off.id })).body.reason,
      ).toBe('STAFF_INACTIVE');
      expect(
        (
          await newCustomer(
            { name: 'x', customerType: 'STAFF', staffUserId: k.staffUserId },
            k.t.adminB,
          )
        ).status,
      ).toBe(400);
      expect(
        (await newCustomer({ name: 'x', customerType: 'WALK_IN' }, k.t.pharmacist)).status,
      ).toBe(403);
      expect(
        (
          await k
            .http()
            .patch(`/pharmacy/customers/${staff.body.id}`)
            .set(k.as(k.t.pharmacist))
            .send({ active: false })
        ).status,
      ).toBe(403);
    });

    it('a pharmacist may read customers (to pick one) but a receptionist may not; hospital B sees none', async () => {
      const list = await k
        .http()
        .get('/pharmacy/customers')
        .set(k.as(k.t.pharmacist))
        .query({ credit: 'yes' });
      expect(list.status).toBe(200);
      expect(list.body.items.every((c: { creditAllowed: boolean }) => c.creditAllowed)).toBe(true);
      expect((await k.http().get('/pharmacy/customers').set(k.as(k.t.receptionist))).status).toBe(
        403,
      );
      expect((await k.http().get('/pharmacy/customers').set(k.as(k.t.adminB))).body.total).toBe(0);
      const c = list.body.items[0];
      expect((await k.http().get(`/pharmacy/customers/${c.id}`).set(k.as(k.t.adminB))).status).toBe(
        404,
      );
    });
  });

  describe('credit sales and dues', () => {
    it('the dues list shows who owes what and how old; settlement takes the oldest bill first, across payment modes', async () => {
      const staff = await staffCustomer();
      const id = staff.body.id as string;
      const first = await sellOnCredit(id, 2, 0); // 200.00 due
      const second = await sellOnCredit(id, 1, 2_000); // 100.00, 20.00 paid: 80.00 due
      expect([first.status, second.status]).toEqual([201, 201]);
      expect(second.body).toMatchObject({ duePaise: 8_000, paymentStatus: 'PART_PAID' });
      const dues = await k.http().get('/pharmacy/dues').set(k.as(k.t.pharmacist));
      const row = dues.body.items.find((d: { customerId: string }) => d.customerId === id);
      expect(row).toMatchObject({
        duePaise: 28_000,
        bills: 2,
        within30Paise: 28_000,
        over60Paise: 0,
      });
      const detail = await k.http().get(`/pharmacy/dues/${id}`).set(k.as(k.t.pharmacist));
      expect(detail.body.bills.map((b: { duePaise: number }) => b.duePaise)).toEqual([
        20_000, 8_000,
      ]);
      expect(detail.body.customer.outstandingPaise).toBe(28_000);

      // 250.00 in two modes: the first bill is cleared (200.00), 50.00 goes to the second
      const settle = (body: Record<string, unknown>, idem = key(), token = k.t.pharmacist) =>
        post(token, '/pharmacy/dues/settle', body, idem);
      const pay = [
        { paymentModeId: k.modes.cash, amountPaise: 15_000 },
        { paymentModeId: k.modes.upi, amountPaise: 10_000, referenceNo: 'UPI-77' },
      ];
      const idem = key();
      const res = await settle({ customerId: id, payments: pay }, idem);
      expect(res.status).toBe(201);
      expect(res.body.receiptNumber).toMatch(/^PR\/2026-27\/\d{5}$/);
      expect(res.body).toMatchObject({ totalPaise: 25_000, replay: false });
      expect(
        res.body.payments.reduce((n: number, p: { amountPaise: number }) => n + p.amountPaise, 0),
      ).toBe(25_000);
      const a = await k.owner.pharmacySale.findFirstOrThrow({ where: { id: first.body.id } });
      const b = await k.owner.pharmacySale.findFirstOrThrow({ where: { id: second.body.id } });
      expect([a.paymentStatus, a.paidPaise]).toEqual(['PAID', 20_000]);
      expect([b.paymentStatus, b.paidPaise]).toEqual(['PART_PAID', 2_000 + 5_000]);
      // the same key answers the same receipt and takes nothing more
      const again = await settle({ customerId: id, payments: pay }, idem);
      expect(again.body.id).toBe(res.body.id);
      expect(again.body.replay).toBe(true);
      expect(
        (await k.owner.pharmacySale.findFirstOrThrow({ where: { id: second.body.id } })).paidPaise,
      ).toBe(7_000);
      // too much, UPI without a reference, a mode of another hospital, nothing owed
      const over = await settle({
        customerId: id,
        payments: [{ paymentModeId: k.modes.cash, amountPaise: 3_001 }],
      });
      expect([over.status, over.body.reason, over.body.duePaise]).toEqual([
        409,
        'PAYMENT_EXCEEDS_DUE',
        3_000,
      ]);
      expect(
        (
          await settle({
            customerId: id,
            payments: [{ paymentModeId: k.modes.upi, amountPaise: 100 }],
          })
        ).body.reason,
      ).toBe('REFERENCE_REQUIRED');
      expect(
        (
          await settle({
            customerId: id,
            payments: [{ paymentModeId: k.modes.cashB, amountPaise: 100 }],
          })
        ).body.reason,
      ).toBe('PAYMENT_MODE_INVALID');
      expect(
        (
          await settle({
            customerId: id,
            payments: [{ paymentModeId: k.modes.cash, amountPaise: 3_000 }],
          })
        ).status,
      ).toBe(201);
      const none = await settle({
        customerId: id,
        payments: [{ paymentModeId: k.modes.cash, amountPaise: 1 }],
      });
      expect([none.status, none.body.reason]).toEqual([409, 'PAYMENT_EXCEEDS_DUE']);
      expect(
        (await k.http().get('/pharmacy/dues').set(k.as(k.t.admin))).body.items.some(
          (d: { customerId: string }) => d.customerId === id,
        ),
      ).toBe(false);
      // the receipt can be opened and printed
      const receipt = await k
        .http()
        .get(`/pharmacy/dues/receipts/${res.body.id}`)
        .set(k.as(k.t.pharmacist));
      expect(receipt.body).toMatchObject({
        receiptNumber: res.body.receiptNumber,
        totalPaise: 25_000,
        header: { legalName: 'Shree Medicals' },
      });
      expect(
        (await k.http().get(`/pharmacy/dues/receipts/${res.body.id}`).set(k.as(k.t.adminB))).status,
      ).toBe(404);
    });

    it('two settlements of the same dues at the same moment: the money is taken once', async () => {
      const staff = await staffCustomer();
      await sellOnCredit(staff.body.id, 1, 0);
      const body = {
        customerId: staff.body.id,
        payments: [{ paymentModeId: k.modes.cash, amountPaise: 10_000 }],
      };
      const [x, y] = await Promise.all([
        post(k.t.pharmacist, '/pharmacy/dues/settle', body, key()),
        post(k.t.admin, '/pharmacy/dues/settle', body, key()),
      ]);
      expect([x.status, y.status].sort()).toEqual([201, 409]);
      expect(
        (await k.http().get(`/pharmacy/customers/${staff.body.id}`).set(k.as(k.t.admin))).body
          .outstandingPaise,
      ).toBe(0);
    });

    it('credit stops at the limit, at the hospital default limit, for a switched-off customer and for a staff member who left', async () => {
      const limited = await staffCustomer({ creditLimitPaise: 15_000 });
      expect((await sellOnCredit(limited.body.id, 1)).status).toBe(201);
      const over = await sellOnCredit(limited.body.id, 1);
      expect([
        over.status,
        over.body.reason,
        over.body.limitPaise,
        over.body.outstandingPaise,
      ]).toEqual([409, 'CREDIT_LIMIT_EXCEEDED', 15_000, 10_000]);
      // a customer with no own limit uses the hospital default
      await k
        .http()
        .put('/pharmacy/billing-settings')
        .set(k.as(k.t.admin))
        .send({ creditLimitDefaultPaise: 5_000 });
      const dflt = await staffCustomer();
      expect(dflt.body.effectiveCreditLimitPaise).toBe(5_000);
      expect((await sellOnCredit(dflt.body.id, 1)).body.reason).toBe('CREDIT_LIMIT_EXCEEDED');
      await k
        .http()
        .put('/pharmacy/billing-settings')
        .set(k.as(k.t.admin))
        .send({ creditLimitDefaultPaise: null });
      expect((await sellOnCredit(dflt.body.id, 1)).status).toBe(201);
      // switched off
      await k
        .http()
        .patch(`/pharmacy/customers/${dflt.body.id}`)
        .set(k.as(k.t.admin))
        .send({ active: false });
      expect((await sellOnCredit(dflt.body.id, 1)).status).toBe(400);
      // the staff member left the hospital: no new credit, the old dues stay
      const left = await staffCustomer();
      await sellOnCredit(left.body.id, 1);
      await k.owner.user.update({
        where: { id: left.body.staffUserId },
        data: { isActive: false },
      });
      expect((await sellOnCredit(left.body.id, 1)).body.reason).toBe('CREDIT_NOT_ALLOWED');
      expect(
        (await k.http().get(`/pharmacy/customers/${left.body.id}`).set(k.as(k.t.admin))).body
          .outstandingPaise,
      ).toBe(10_000);
    });

    it('settling and reading dues needs the right; a person who can only sell cannot take dues', async () => {
      const staff = await staffCustomer();
      await sellOnCredit(staff.body.id, 1);
      const limited = await k.limitedSeller();
      const body = {
        customerId: staff.body.id,
        payments: [{ paymentModeId: k.modes.cash, amountPaise: 100 }],
      };
      expect((await post(limited, '/pharmacy/dues/settle', body, key())).status).toBe(403);
      expect((await k.http().get('/pharmacy/dues').set(k.as(limited))).status).toBe(403);
      for (const token of [k.t.receptionist, k.t.nobody]) {
        expect((await post(token, '/pharmacy/dues/settle', body, key())).status).toBe(403);
        expect((await k.http().get('/pharmacy/dues').set(k.as(token))).status).toBe(403);
      }
      expect(
        (
          await post(
            k.t.adminB,
            '/pharmacy/dues/settle',
            { ...body, payments: [{ paymentModeId: k.modes.cashB, amountPaise: 100 }] },
            key(),
          )
        ).status,
      ).toBe(404);
      expect((await post(k.t.pharmacist, '/pharmacy/dues/settle', body)).status).toBe(400);
      expect((await k.http().get('/pharmacy/dues').set(k.as(k.t.adminEast))).body.total).toBe(0);
    });
  });

  describe('the dues file', () => {
    it('an admin downloads the dues as Excel with the staff code; a pharmacist may not', async () => {
      const staff = await staffCustomer({ name: 'Excel Staff Nurse' });
      await sellOnCredit(staff.body.id, 1);
      const res = await k
        .http()
        .get('/pharmacy/dues/export')
        .set(k.as(k.t.admin))
        .buffer(true)
        .parse((r, cb) => {
          const chunks: Buffer[] = [];
          r.on('data', (c: Buffer) => chunks.push(c));
          r.on('end', () => cb(null, Buffer.concat(chunks)));
        });
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('spreadsheetml');
      expect(res.headers['cache-control']).toBe('no-store');
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(res.body as Buffer);
      const sheet = wb.worksheets[0]!;
      expect((sheet.getRow(1).values as unknown[]).slice(1)).toEqual([
        'Customer',
        'Type',
        'Staff code',
        'Phone',
        'Open bills',
        'Oldest bill',
        'Due (rupees)',
      ]);
      let found: string[] | null = null;
      sheet.eachRow((r, n) => {
        if (n > 1 && r.getCell(1).text === 'Excel Staff Nurse')
          found = [r.getCell(2).text, r.getCell(5).text, r.getCell(7).text];
      });
      expect(found).toEqual(['STAFF', '1', '100']);
      expect((await k.http().get('/pharmacy/dues/export').set(k.as(k.t.pharmacist))).status).toBe(
        403,
      );
    });
  });
});
