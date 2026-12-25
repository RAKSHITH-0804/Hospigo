import ExcelJS from 'exceljs';
import { bootBillingKit, type BillingKit } from '../../database/pharmacy-billing-test-kit';

/** Pharmacy money in the daily collection: its own block, added only when it matches (hospigo_test). */
describe('Pharmacy money in the daily collection (HTTP, hospigo_test)', () => {
  jest.setTimeout(240_000);

  let k: BillingKit;
  let seq = 0;
  const key = () => `bc-${k.stamp}-${(seq += 1)}-key`;
  const post = (token: string, url: string, body: Record<string, unknown>) =>
    k.http().post(url).set(k.as(token)).set('Idempotency-Key', key()).send(body);
  let today = '';
  let both = '';
  let booksOnly = '';
  let wide = '';

  const report = (token: string, query: Record<string, string> = {}) =>
    k
      .http()
      .get('/opd/reports/daily-collection')
      .set(k.as(token))
      .query({ date: today, ...query });

  beforeAll(async () => {
    k = await bootBillingKit('BCOL');
    k.clock.set(new Date());
    today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const supplier = await k.supplier();
    expect((await k.profile()).status).toBe(200);
    const medicine = await k.medicine({ name: 'Billing A', gstRateBp: 500 });
    await k.receive(medicine.id, supplier, { enteredQuantity: 60 });

    // one strip (100.00) half in cash, half in UPI
    const sale = await post(k.t.pharmacist, '/pharmacy/sales', {
      lines: [{ medicineId: medicine.id, unit: 'STRIP', quantity: 1 }],
      payments: [
        { paymentModeId: k.modes.cash, amountPaise: 5_000 },
        { paymentModeId: k.modes.upi, amountPaise: 5_000, referenceNo: 'UPI-1' },
      ],
    });
    expect(sale.status).toBe(201);
    // two strips on credit: 60.00 paid now, 140.00 due; then 20.00 of the due is paid
    const staff = await k.newStaff();
    const customer = await post(k.t.admin, '/pharmacy/customers', {
      name: `Sister ${k.tag()}`,
      customerType: 'STAFF',
      staffUserId: staff.id,
      creditAllowed: true,
    });
    expect(customer.status).toBe(201);
    const credit = await post(k.t.admin, '/pharmacy/sales', {
      customer: { id: customer.body.id },
      lines: [{ medicineId: medicine.id, unit: 'STRIP', quantity: 2 }],
      payments: [{ paymentModeId: k.modes.cash, amountPaise: 6_000 }],
    });
    expect(credit.status).toBe(201);
    const settle = await post(k.t.admin, '/pharmacy/dues/settle', {
      customerId: customer.body.id,
      payments: [{ paymentModeId: k.modes.cash, amountPaise: 2_000 }],
    });
    expect(settle.status).toBe(201);
    // the first bill's strip comes back: 100.00 returned in cash
    const first = await k.owner.pharmacySale.findFirstOrThrow({
      where: { tenantId: k.A.tenant, customerId: null },
    });
    const back = await post(k.t.admin, `/pharmacy/sales/${first.id}/returns`, {
      reason: 'Wrong strength',
      lines: [{ lineNo: 1, unit: 'STRIP', quantity: 1 }],
      refunds: [{ paymentModeId: k.modes.cash, amountPaise: 10_000 }],
    });
    expect(back.status).toBe(201);

    const person = async (name: string, permissions: string[]) =>
      (await k.kit.person(k.A, name, [k.A.main], { permissions, scope: 'BRANCH' })).token(k.A.main);
    both = await person('books', ['opd.reports.read', 'pharmacy.reports.read']);
    booksOnly = await person('opdbooks', ['opd.reports.read']);
    wide = (await k.kit.cast(k.A)).admin;
  });
  afterAll(async () => k.close());

  // payments: 50 + 50 + 60 + 20 = 180.00; returned 100.00; the 120.00 still due is not money
  const MONEY = { collectedPaise: 18_000, refundedPaise: 10_000, netPaise: 8_000 };

  it('adds payments less refunds, not the sales on credit and not the due receipts twice', async () => {
    const body = (await report(both).expect(200)).body;
    expect(body.pharmacy).toMatchObject({
      status: 'INCLUDED',
      payments: 4,
      refunds: 1,
      ...MONEY,
      ledger: { paymentPaise: 18_000, refundPaise: 10_000, matches: true },
    });
    expect(
      body.pharmacy.byMode.map((r: { key: string; netPaise: number }) => [r.key, r.netPaise]),
    ).toEqual([
      ['CASH', 3_000],
      ['UPI', 5_000],
    ]);
    // the report's own rows and totals are untouched by it, and the combined total is theirs plus pharmacy
    expect(body.totals).toMatchObject({ collectedPaise: 0, netPaise: 0 });
    expect(body.byMode).toEqual([]);
    expect(body.ledger.matches).toBe(true);
    expect(body.overall).toEqual(MONEY);
    expect(body.deposits).toMatchObject({ takenPaise: 0, returnedPaise: 0, heldNowPaise: 0 });
    const lines = await k.owner.auditLog.findMany({
      where: { tenantId: k.A.tenant, action: 'OPD_REPORT_VIEW' },
    });
    expect(lines.at(-1)!.metadata).toMatchObject({ pharmacy: true });
    expect(JSON.stringify(lines.map((l) => l.metadata))).not.toContain('18000');
  });

  it('applies the payment mode filter to it too', async () => {
    const body = (await report(both, { paymentMode: 'UPI' }).expect(200)).body;
    expect(body.pharmacy).toMatchObject({
      status: 'INCLUDED',
      collectedPaise: 5_000,
      refundedPaise: 0,
      netPaise: 5_000,
      ledger: { matches: null },
    });
    expect(body.overall.netPaise).toBe(5_000);
  });

  it('takes the signed-in branch named by its id', async () => {
    const body = (await report(both, { branch: k.A.main }).expect(200)).body;
    expect(body.pharmacy.status).toBe('INCLUDED');
  });

  /** A block that is left out carries its reason and no number at all. */
  const leftOut = (body: { pharmacy: object; overall: { netPaise: number } }, reason: string) => {
    expect(body.pharmacy).toEqual({ status: 'LEFT_OUT', reason });
    expect(body.overall.netPaise).toBe(0);
  };

  it.each([
    ['billType', 'CONSULTATION'],
    ['billType', 'IPD_DEPOSIT'],
  ])('leaves it out with a %s filter', async (name, value) => {
    leftOut((await report(both, { [name]: value }).expect(200)).body, 'FILTER');
  });

  it('leaves it out with a doctor, department or test filter', async () => {
    const doctor = await k.kit.person(k.A, 'dr', [k.A.main]);
    await k.owner.doctorProfile.create({
      data: { tenantId: k.A.tenant, userId: doctor.id, code: 'DRB1', department: 'General' },
    });
    await k.owner.chargeItem.create({
      data: { tenantId: k.A.tenant, code: 'CBC', name: 'Blood count', kind: 'INVESTIGATION' },
    });
    for (const filter of [{ doctor: 'DRB1' }, { department: 'General' }, { test: 'CBC' }]) {
      leftOut((await report(both, filter).expect(200)).body, 'FILTER');
    }
  });

  it('never puts one branch pharmacy money into another branch or into all branches', async () => {
    // the Super Admin holds both rights everywhere and is signed in to the main branch
    expect((await report(wide).expect(200)).body.pharmacy.status).toBe('INCLUDED');
    leftOut((await report(wide, { branch: k.A.east }).expect(200)).body, 'OTHER_BRANCH');
    leftOut((await report(wide, { branch: 'ALL' }).expect(200)).body, 'OTHER_BRANCH');
  });

  it('sends no amount without the pharmacy report right, whatever branch or filter', async () => {
    for (const query of [{}, { paymentMode: 'CASH' }, { billType: 'CONSULTATION' }]) {
      const body = (await report(booksOnly, query).expect(200)).body;
      leftOut(body, 'NOT_ALLOWED');
      expect(JSON.stringify(body)).not.toContain('18000');
    }
  });

  it('asks the pharmacy right on the signed-in branch itself, not on just any branch', async () => {
    const person = await k.kit.person(k.A, 'twob', [k.A.main, k.A.east], {
      permissions: ['opd.reports.read'],
      scope: 'BRANCH',
    });
    const permission = await k.owner.permission.findUniqueOrThrow({
      where: { code: 'pharmacy.reports.read' },
    });
    const role = await k.owner.role.create({
      data: { tenantId: k.A.tenant, code: `R_EASTPH_${k.stamp}`, name: 'East pharmacy books' },
    });
    await k.owner.rolePermission.create({
      data: { tenantId: k.A.tenant, roleId: role.id, permissionId: permission.id },
    });
    const assignment = await k.owner.roleAssignment.create({
      data: { tenantId: k.A.tenant, userId: person.id, roleId: role.id, scopeType: 'BRANCH' },
    });
    await k.owner.roleAssignmentBranch.create({
      data: { tenantId: k.A.tenant, assignmentId: assignment.id, branchId: k.A.east },
    });
    leftOut((await report(person.token(k.A.main)).expect(200)).body, 'NOT_ALLOWED');
  });

  it('puts payments and refunds on each side of midnight on their own day, by the hospital zone', async () => {
    // two past days; midnight in Asia/Kolkata is 18:30 UTC, so a day taken in UTC would merge the two sides
    const dayAt = (ago: number) =>
      new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
    const [first, second] = [dayAt(4), dayAt(3)];
    const lastSecond = new Date(`${first}T18:29:59Z`);
    const midnight = new Date(`${first}T18:30:00Z`);
    const medicine = await k.medicine({ name: 'Billing Night', gstRateBp: 500 });
    await k.receive(medicine.id, await k.supplier(), { enteredQuantity: 20 });
    const sell = async (strips: number) => {
      const sale = await post(k.t.pharmacist, '/pharmacy/sales', {
        lines: [{ medicineId: medicine.id, unit: 'STRIP', quantity: strips }],
        payments: [{ paymentModeId: k.modes.cash, amountPaise: strips * 10_000 }],
      });
      expect(sale.status).toBe(201);
      return sale.body.id as string;
    };
    const giveBack = async (saleId: string, strips: number) => {
      const back = await post(k.t.admin, `/pharmacy/sales/${saleId}/returns`, {
        reason: 'Wrong strength',
        lines: [{ lineNo: 1, unit: 'STRIP', quantity: strips }],
        refunds: [{ paymentModeId: k.modes.cash, amountPaise: strips * 10_000 }],
      });
      expect(back.status).toBe(201);
    };
    const early = await sell(3);
    await giveBack(early, 1);
    const late = await sell(5);
    await giveBack(early, 2);

    // the database dates this money with its own clock and keeps the rows unchanged, so the owner moves them
    const move = (amounts: number[], at: Date) =>
      k.owner.$transaction(async (tx) => {
        for (const [table, column] of [
          ['pharmacy_sale_payments', 'paid_at'],
          ['pharmacy_return_refunds', 'created_at'],
          ['pharmacy_ledger_entries', 'posted_at'],
        ] as const) {
          await tx.$executeRawUnsafe(`ALTER TABLE ${table} DISABLE TRIGGER ${table}_refuse_update`);
          await tx.$executeRawUnsafe(
            `UPDATE ${table} SET ${column} = $1
              WHERE sale_id = ANY($2) AND amount_paise = ANY($3)
              ${table === 'pharmacy_ledger_entries' ? "AND entry_type IN ('PAYMENT', 'REFUND')" : ''}`,
            at,
            [early, late],
            amounts,
          );
          await tx.$executeRawUnsafe(`ALTER TABLE ${table} ENABLE TRIGGER ${table}_refuse_update`);
        }
      });
    await move([30_000, 10_000], lastSecond);
    await move([50_000, 20_000], midnight);

    for (const [date, collectedPaise, refundedPaise] of [
      [first, 30_000, 10_000],
      [second, 50_000, 20_000],
    ] as const) {
      expect((await report(both, { date }).expect(200)).body.pharmacy).toMatchObject({
        status: 'INCLUDED',
        payments: 1,
        refunds: 1,
        collectedPaise,
        refundedPaise,
        ledger: { paymentPaise: collectedPaise, refundPaise: refundedPaise, matches: true },
      });
    }
  });

  it('leaves the files without pharmacy money', async () => {
    const get = (kind: string) =>
      k.http().get(`/opd/reports/daily-collection.${kind}`).set(k.as(both)).query({ date: today });
    const csv = (await get('csv').expect(200)).text;
    expect(csv).not.toContain('180.00');
    expect(csv.split('\r\n')[1]).toContain('0.00');
    const file = await get('xlsx')
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(file.body as ExcelJS.Buffer);
    const values: unknown[] = [];
    book.eachSheet((sheet) => sheet.eachRow((row) => values.push(...(row.values as unknown[]))));
    expect(values).not.toContain(180);
  });

  it('keeps another hospital out, and says nothing about pharmacy where the module is off', async () => {
    const other = (
      await k.kit.person(k.B, 'books', [k.B.main], {
        permissions: ['opd.reports.read', 'pharmacy.reports.read'],
        scope: 'BRANCH',
      })
    ).token(k.B.main);
    expect((await report(other).expect(200)).body.pharmacy).toMatchObject({
      status: 'INCLUDED',
      collectedPaise: 0,
    });
    await k.owner.branchModule.updateMany({
      where: { tenantId: k.B.tenant, module: { code: 'PHARMACY' } },
      data: { enabledByIndigo: false },
    });
    expect((await report(other).expect(200)).body.pharmacy).toBeNull();
  });
});
