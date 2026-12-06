import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import PharmacyPrescriptionPrintPage from '@/app/app/pharmacy/prescriptions/[id]/print/page';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import { rxPrescriptionItems, type RxPrintData } from '@/lib/pharmacy/rx-print';
import { makeTemplate, withBoxes, withFields } from '@/lib/print/print-test-fixtures';

const sessionMock = jest.fn();
const routes = new Map<string, unknown>();

jest.mock('next/navigation', () => ({
  redirect: (target: string) => {
    throw new Error(`REDIRECT:${target}`);
  },
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), refresh: jest.fn() }),
  usePathname: () => '/app/pharmacy',
}));
jest.mock('next/link', () => {
  return function Link({ href, children, ...props }: { href: string; children: ReactNode }) {
    return (
      <a href={href} {...props}>
        {children}
      </a>
    );
  };
});
jest.mock('@/lib/patients/server', () => ({
  ...jest.requireActual('@/lib/patients/server'),
  fetchStaffOnServer: async (path: string) =>
    routes.has(path) ? routes.get(path) : { status: 'notFound' },
}));
jest.mock('@/lib/auth/guards', () => ({
  requireKind: async () => sessionMock(),
}));
jest.mock('@/components/patients/print-button', () => ({
  PrintButton: ({ label }: { label: string }) => <button type="button">{label}</button>,
}));

const copy = staffCopy.print.prescription;
const ok = (data: unknown) => ({ status: 'ok', data });
const params = { params: Promise.resolve({ id: 'c1' }) };
const session = (permissions: string[]) => ({
  id: 'u1',
  kind: 'HOSPITAL',
  hospitalName: 'Nandavana Hospital',
  permissions,
});

const data = (over: Partial<RxPrintData> = {}): RxPrintData => ({
  consultationId: 'c1',
  status: 'OPEN',
  amended: false,
  visitDate: '2026-12-05',
  token: 'T12',
  patient: {
    name: 'Asha Rao',
    uhid: 'UH100',
    gender: null,
    ageYears: 34,
    age: null,
    dobIsEstimated: false,
  },
  doctor: {
    printName: 'Dr. M. Rao',
    department: 'Medicine',
    qualifications: 'MBBS, MD',
    speciality: null,
    registrationNo: 'KMC/12345',
    signatureImageId: 'sig-1',
  },
  lines: [
    {
      lineNo: 2,
      medicineName: 'Cough syrup',
      dose: '5 ml',
      frequency: 'twice a day',
      duration: '3 days',
      instructions: 'after food',
      state: 'BOUGHT_OUTSIDE',
    },
    {
      lineNo: 1,
      medicineName: 'Paracetamol 500',
      dose: '1 tab',
      frequency: 'TDS',
      duration: '3 days',
      instructions: null,
      state: 'PENDING',
    },
  ],
  ...over,
});

const template = (fields: string[]) =>
  withFields(
    makeTemplate('PRESCRIPTION', { paper: 'A5', pageWidthMm: 148, pageHeightMm: 210 }),
    fields,
  );

beforeEach(() => {
  routes.clear();
  sessionMock.mockReset();
});

describe('pharmacy prescription print page', () => {
  it('a person with only the print tick prints through the hospital template, with the state of each medicine', async () => {
    sessionMock.mockResolvedValue(session(['pharmacy.prescriptions.print']));
    routes.set('/pharmacy/prescriptions/c1/print-data', ok(data()));
    routes.set(
      '/print-templates/PRESCRIPTION',
      ok(template(['patientName', 'medicines', 'doctorName'])),
    );
    const { container } = render(await PharmacyPrescriptionPrintPage(params));
    expect(container.querySelector('style')?.textContent).toBe(
      '@page { size: 148mm 210mm; margin: 0; }',
    );
    expect(screen.getByText('Asha Rao')).toBeTruthy();
    expect(screen.getByText(/1\. Paracetamol 500/)).toBeTruthy();
    expect(
      screen.getByText(
        /2\. Cough syrup · 5 ml · twice a day · 3 days \(after food\) \[Bought outside\]/,
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/\[Pending\]/)).toBeNull();
    expect(screen.getByText(/Dr\. M\. Rao/)).toBeTruthy();
    expect(screen.getByRole('button', { name: copy.print })).toBeTruthy();
  });

  it('prints the signature of the completed note and the logo', async () => {
    const base = template(['patientName']);
    const withPictures = withBoxes(base, [
      ...base.layout.elements,
      { id: 'logo', type: 'IMAGE', slot: 'LOGO', xMm: 5, yMm: 5, widthMm: 30, heightMm: 20 },
      { id: 'sig', type: 'IMAGE', slot: 'SIGNATURE', xMm: 90, yMm: 170, widthMm: 40, heightMm: 20 },
    ]);
    sessionMock.mockResolvedValue(session(['pharmacy.prescriptions.print']));
    routes.set('/pharmacy/prescriptions/c1/print-data', ok(data()));
    routes.set('/print-templates/PRESCRIPTION', ok(withPictures));
    routes.set('/settings/branding', ok({ logo: { id: 'logo-9' }, canWrite: false, limits: {} }));
    const { container } = render(await PharmacyPrescriptionPrintPage(params));
    const sources = [...container.querySelectorAll('img.print-image')].map((i) =>
      i.getAttribute('src'),
    );
    expect(sources).toEqual(
      expect.arrayContaining(['/api/staff/images/logo-9', '/api/staff/images/sig-1']),
    );
  });

  it('without the print permission the person goes home with the usual notice', async () => {
    sessionMock.mockResolvedValue(session(['pharmacy.inbox.read']));
    routes.set('/pharmacy/prescriptions/c1/print-data', ok(data()));
    await expect(PharmacyPrescriptionPrintPage(params)).rejects.toThrow(
      `REDIRECT:${sessionConfig.homeHospital}?notice=no-permission`,
    );
  });

  it('says calmly when the prescription is not found, the template is off or the API fails', async () => {
    sessionMock.mockResolvedValue(session(['pharmacy.prescriptions.print']));
    routes.set(
      '/print-templates/PRESCRIPTION',
      ok({ ...template(['patientName']), enabled: false }),
    );
    const missing = render(await PharmacyPrescriptionPrintPage(params));
    expect(screen.getByText(copy.notFoundTitle)).toBeTruthy();
    missing.unmount();
    routes.set('/pharmacy/prescriptions/c1/print-data', ok(data()));
    const off = render(await PharmacyPrescriptionPrintPage(params));
    expect(screen.getByText(copy.switchedOffTitle)).toBeTruthy();
    off.unmount();
    routes.set('/pharmacy/prescriptions/c1/print-data', { status: 'error', code: 'UNAVAILABLE' });
    render(await PharmacyPrescriptionPrintPage(params));
    expect(screen.getByRole('alert')).toBeTruthy();
  });
});

describe('rxPrescriptionItems', () => {
  it('gives every template field of the prescription, leaves what is missing empty, and marks an amended copy', () => {
    const items = rxPrescriptionItems({
      hospitalName: 'Nandavana Hospital',
      data: data({
        amended: true,
        token: null,
        patient: { ...data().patient, ageYears: null },
        doctor: { ...data().doctor, department: null, signatureImageId: null },
      }),
    });
    const byKey = Object.fromEntries(items.map((i) => [i.key, i]));
    expect(Object.keys(byKey)).toEqual([
      'hospitalName',
      'patientName',
      'uhid',
      'age',
      'gender',
      'visitDate',
      'token',
      'doctorName',
      'doctorDepartment',
      'doctorQualifications',
      'doctorSpeciality',
      'doctorRegistrationNo',
      'doctorSignature',
      'medicines',
      'amendedMark',
    ]);
    expect((byKey.token as { text: string }).text).toBe('');
    expect((byKey.age as { text: string }).text).toBe('');
    expect((byKey.doctorDepartment as { text: string }).text).toBe('');
    expect((byKey.amendedMark as { text: string }).text).toBe(copy.amended);
    expect((byKey.medicines as { lines: string[] }).lines).toHaveLength(2);
  });

  it('never prints a phone number, and only names the state of a line that is not pending', () => {
    const items = rxPrescriptionItems({ hospitalName: 'H', data: data() });
    expect(JSON.stringify(items)).not.toMatch(/phone|9876543210/i);
    const lines = (items.find((i) => i.key === 'medicines') as { lines: string[] }).lines;
    expect(lines[0]).not.toContain('[');
    expect(lines[1]).toContain('[Bought outside]');
  });
});
