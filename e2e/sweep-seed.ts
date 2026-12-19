import { giveReceptionScanRights } from './test-db';

/**
 * Scans in every status for the UI sweep (isolated stack only, through the API, like e2e/batch3.spec.ts):
 * Waiting (billed), In progress (started), Done (completed) and Reported (typed report).
 */
const API = process.env.E2E_API_URL || 'http://127.0.0.1:3100';
const RECEPTION = 'kavita.rao@lakeshore.example.org';

async function apiLogin(email: string): Promise<string> {
  const response = await fetch(`${API}/auth/hospital/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      accessCode: 'lakeshore-main',
      email,
      password: process.env.SEED_STAFF_PASSWORD,
    }),
  });
  return ((await response.json()) as { accessToken: string }).accessToken;
}

const STAGES = ['waiting', 'progress', 'done', 'reported'] as const;

export async function makeScansInAllStatuses(): Promise<void> {
  await giveReceptionScanRights(RECEPTION);
  const call = async (method: string, url: string, token: string, body?: unknown) => {
    const r = await fetch(API + url, {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    return {
      status: r.status,
      body: (await r.json().catch(() => null)) as Record<string, unknown> | null,
    };
  };
  const reception = await apiLogin(RECEPTION);
  const tech = await apiLogin('suresh.pillai@lakeshore.example.org');
  const radiologist = await apiLogin('rohan.mehta@lakeshore.example.org');
  const catalogue = await call(
    'GET',
    '/radiology/scans',
    await apiLogin('anjali.nair@lakeshore.example.org'),
  );
  const scans = (catalogue.body?.items ?? []) as Array<{ id: string; pricePaise: number }>;
  const stamp = Date.now();
  for (const [i, stage] of STAGES.entries()) {
    const patient = await call('POST', '/patients', reception, {
      name: `Sweep Scan ${stamp}${i}`,
      gender: 'F',
      dateOfBirth: '1988-03-14',
      phone: `98450${String(10000 + (stamp % 80000) + i * 7)}`,
    });
    const scan = scans[i % scans.length]!;
    const order = await call('POST', '/radiology/orders/reception', reception, {
      patientId: patient.body!.id as string,
      chargeItemIds: [scan.id],
      emergency: false,
      idempotencyKey: `E2E-SW-${stamp}-${i}`,
    });
    const visitId = order.body!.visitId as string;
    const orders = await call('GET', `/opd/visits/${visitId}/investigations`, reception);
    const bill = await call('POST', `/radiology/investigations/${visitId}/bills`, reception, {
      orderIds: (orders.body!.orders as Array<{ id: string }>).map((o) => o.id),
      idempotencyKey: `E2E-SW-B-${stamp}-${i}`,
      expectedTotalPaise: scan.pricePaise,
      payments: [{ paymentModeCode: 'CASH', amountPaise: scan.pricePaise }],
    });
    const study = (bill.body!.scans as Array<{ id: string }>)[0]!.id;
    if (stage === 'waiting') continue;
    await call('POST', `/radiology/studies/${study}/start`, tech, { contrastUsed: false });
    if (stage === 'progress') continue;
    await call('POST', `/radiology/studies/${study}/complete`, tech, {
      contrastUsed: false,
      usage: [],
    });
    if (stage === 'done') continue;
    await call('POST', `/radiology/studies/${study}/report/typed`, radiologist, {
      findings: 'The visualised structures appear normal.',
      impression: 'No acute abnormality.',
    });
  }
}
