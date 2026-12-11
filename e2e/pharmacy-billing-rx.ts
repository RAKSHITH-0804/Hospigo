import { expect, type Browser, type Page } from '@playwright/test';
import { signedIn } from './helpers';
import { personNameFor } from './realistic';
import { post } from './pharmacy-billing-setup';

/**
 * A completed prescription for the browser tests of "Bill this": reception registers a patient and takes a visit, the
 * doctor writes the prescription and completes it. Returns what the pharmacy inbox shows (found by the patient name).
 */
let seq = 0;
export type MadePrescription = { consultationId: string; patientName: string };

export async function makePrescription(
  browser: Browser,
  pharmacyPage: Page,
  items: Array<{ medicineId: string; dose: string; frequency: string; duration: string }>,
): Promise<MadePrescription> {
  seq += 1;
  const stamp = Date.now();
  const patientName = personNameFor(`Rx${stamp}${seq}`);
  const reception = await signedIn(browser, 'reception');
  const doctor = await signedIn(browser, 'doctor');
  try {
    const page = reception.page;
    await page.goto('/app/patients/new');
    await page.getByLabel('Full name *').fill(patientName);
    await page.getByRole('button', { name: 'Age', exact: true }).click();
    await page.getByLabel('Age in years').fill('41');
    await page.getByLabel('Phone *').fill(`9${String(stamp + seq).slice(-9)}`);
    await page.getByRole('button', { name: 'Register', exact: true }).click();
    await page.waitForURL(/\/app\/patients\/(?!new)[a-z0-9]+$/);
    await page.getByRole('link', { name: 'New visit' }).click();
    await page.getByRole('radio', { name: /Sunita Deshpande/ }).check();
    await page
      .getByRole('button', { name: /Take cash/ })
      .first()
      .click();
    await page.waitForURL(/\/receipt$/);
    const visitId = page.url().split('/visits/')[1]!.split('/')[0]!;
    const d = doctor.page;
    await d.goto(`/app/opd/visits/${visitId}/consult`);
    const base = `/api/staff/opd/visits/${visitId}`;
    await post(d, `${base}/start`, {});
    await post(d, `${base}/consultation`, { complaints: 'Fever', diagnosis: 'Viral fever' }, 'PUT');
    await post(d, `${base}/prescription`, { items }, 'PUT');
    await post(d, `${base}/complete`, {});
  } finally {
    await reception.close();
    await doctor.close();
  }
  const found = await (
    await pharmacyPage.request.get('/api/staff/pharmacy/prescriptions', {
      params: { q: patientName, filter: 'all' },
    })
  ).json();
  const row = (found.items as Array<{ consultationId: string; patient: { name: string } }>).find(
    (r) => r.patient.name === patientName,
  );
  expect(row, `the prescription of ${patientName} is in the inbox`).toBeTruthy();
  return { consultationId: row!.consultationId, patientName };
}
