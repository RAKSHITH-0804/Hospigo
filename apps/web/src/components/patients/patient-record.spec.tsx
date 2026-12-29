import fs from 'fs';
import path from 'path';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { PatientRecord } from '@/components/patients/patient-record';
import { staffCopy } from '@/config/staff-copy';
import { safePaperSize, slipPageRule } from '@/lib/patients/format';
import type { PatientOverviewState } from '@/lib/opd/types';
import type { FormConfigField, PatientDetail } from '@/lib/patients/types';

jest.mock('next/link', () => {
  return function Link({
    href,
    children,
    ...props
  }: {
    href: string;
    children: ReactNode;
    [key: string]: unknown;
  }) {
    return (
      <a href={href} {...props}>
        {children}
      </a>
    );
  };
});

const copy = staffCopy.patients;

const detail: PatientDetail = {
  id: 'p1',
  uhid: 'NREG0001',
  name: 'Mock Alpha',
  gender: 'F',
  dateOfBirth: '1990-01-15T00:00:00.000Z',
  ageYears: 36,
  dobIsEstimated: false,
  phone: '+919876543210',
  email: 'alpha@example.test',
  addressStreet: '1 Test Street',
  addressCross: null,
  addressArea: null,
  addressCity: 'Mockville',
  addressState: null,
  addressPincode: '560001',
  registeredBranchId: 'b1',
  isActive: true,
  customFieldValues: [
    { code: 'title', optionId: 'opt-ms', optionLabel: 'Ms' },
    { code: 'score', valueNumber: 7 },
  ],
};

const formFields: FormConfigField[] = [
  {
    code: 'title',
    label: 'Title',
    dataType: 'DROPDOWN',
    required: false,
    sortOrder: 1,
    section: 'PERSONAL',
  },
  {
    code: 'score',
    label: 'Score',
    dataType: 'NUMBER',
    required: false,
    sortOrder: 2,
    section: 'OTHER',
  },
];

describe('PatientRecord', () => {
  it('shows the overview sections from the props (no fetch)', () => {
    const fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
    render(<PatientRecord patient={detail} formFields={formFields} canWrite />);
    expect(screen.getByRole('heading', { name: 'Mock Alpha' })).toBeTruthy();
    expect(screen.getByText(copy.record.sectionDemographics)).toBeTruthy();
    expect(screen.getByText(copy.record.sectionContact)).toBeTruthy();
    expect(screen.getByText(copy.record.sectionAddress)).toBeTruthy();
    // the title is part of the full name; only the hospital's own other fields get the extra card
    expect(screen.getByText(copy.record.sectionCustom)).toBeTruthy();
    expect(screen.getByText('Score')).toBeTruthy();
    expect(screen.getByText('Female')).toBeTruthy();
    expect(screen.getByText('Ms Mock Alpha')).toBeTruthy();
    expect(screen.getByText('560001')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a real date of birth shows the date (table format) and the age', () => {
    render(<PatientRecord patient={detail} formFields={formFields} canWrite={false} />);
    expect(screen.getByText(copy.form.dateOfBirth)).toBeTruthy();
    expect(screen.getByText('15 Jan 1990')).toBeTruthy();
    expect(screen.getByText('36 y', { selector: 'dd' })).toBeTruthy();
    expect(screen.queryByText(/approx/)).toBeNull();
  });

  it('an estimated date of birth shows the approximate age and no date', () => {
    render(
      <PatientRecord
        patient={{ ...detail, dobIsEstimated: true, ageYears: 33 }}
        formFields={formFields}
        canWrite={false}
      />,
    );
    expect(screen.getByText(copy.record.ageApproximateShort.replace('{age}', '33 y'))).toBeTruthy();
    expect(screen.getByText('About 33 y')).toBeTruthy();
    expect(screen.queryByText(/^Age 33/)).toBeNull();
    expect(screen.queryByText(copy.form.dateOfBirth)).toBeNull();
    expect(screen.queryByText(/1990|Jan/)).toBeNull();
  });

  it('shows the phone in the spaced format', () => {
    render(
      <PatientRecord
        patient={{ ...detail, phone: '+917000000039' }}
        formFields={formFields}
        canWrite
      />,
    );
    // on the person card and in the Contact card
    expect(screen.getAllByText('+91 70000 00039')).toHaveLength(2);
  });

  it('shows the person card like the design: avatar with initials, name, "UHID · age / gender", phone below', () => {
    render(<PatientRecord patient={detail} formFields={formFields} canWrite />);
    expect(screen.getByRole('img', { name: /Mock Alpha/ }).textContent).toBe('MA');
    expect(screen.getByRole('heading', { name: 'Mock Alpha' })).toBeTruthy();
    const card = screen.getByTestId('patient-header');
    const [line, phone] = Array.from(card.querySelectorAll('.ui-person-header-line'));
    expect(line!.textContent).toBe('NREG0001 · 36 y / Female');
    expect(phone!.textContent).toBe('+91 98765 43210');
  });

  it('the person card shows the last visit facts only when there is a visit to show', () => {
    const { unmount } = render(<PatientRecord patient={detail} canWrite={false} />);
    expect(screen.queryByText(copy.record.tokenNo)).toBeNull();
    unmount();
    const visit = {
      id: 'v1',
      createdAt: '2026-12-27T04:00:00.000Z',
      visitDate: '2026-12-27',
      status: 'WAITING',
      token: { label: 'T9' },
      doctor: { name: 'Sunita Deshpande', department: 'General' },
    };
    render(
      <PatientRecord
        patient={detail}
        canWrite={false}
        overview={
          {
            status: 'ok',
            data: { visits: { items: [visit], total: 1 }, samePhone: [] },
          } as unknown as PatientOverviewState
        }
      />,
    );
    const card = screen.getByTestId('patient-header');
    expect(card.querySelector('dl')!.textContent).toContain('Sunita Deshpande');
    expect(card.querySelector('dl')!.textContent).toContain(copy.record.tokenNo);
    expect(card.querySelector('dl')!.textContent).toContain(copy.record.department);
  });

  it('"View profile" shows on the other tabs and goes back to the Overview', () => {
    render(<PatientRecord patient={detail} canWrite={false} />);
    expect(screen.queryByRole('button', { name: copy.record.viewProfile })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: copy.record.tabBills }));
    fireEvent.click(screen.getByRole('button', { name: copy.record.viewProfile }));
    expect(
      screen.getByRole('tab', { name: copy.record.tabOverview }).getAttribute('aria-selected'),
    ).toBe('true');
    expect(screen.getByText(copy.record.sectionDemographics)).toBeTruthy();
  });

  it('the overview cards sit beside the actions: 2 columns while there is room, else 1; wide cards span both', () => {
    render(<PatientRecord patient={detail} formFields={formFields} canWrite />);
    expect(screen.getByTestId('patient-overview').className).toBe('overview-grid');
    const css = fs.readFileSync(path.join(__dirname, '../../app/area-patients.css'), 'utf8');
    expect(css).toMatch(
      /@container overview \(width >= 34rem\) \{\s*\.overview-grid \{\s*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/,
    );
    expect(css).toMatch(/\.overview-card-wide \{\s*grid-column: span 2/);
    // one fact a line: label at the left, value at the right
    expect(css).toMatch(/\.overview-fact \{[^}]*justify-content: space-between/);
  });

  it('links to edit (write only); one Print menu replaces the slip and card buttons', () => {
    const { unmount } = render(<PatientRecord patient={detail} formFields={formFields} canWrite />);
    expect(screen.getByRole('link', { name: copy.record.editPatient }).getAttribute('href')).toBe(
      '/app/patients/p1/edit',
    );
    expect(screen.getByRole('button', { name: copy.printMenu.trigger })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /slip|card/i })).toBeNull();
    unmount();
    render(<PatientRecord patient={detail} formFields={formFields} canWrite={false} />);
    expect(screen.queryByRole('link', { name: copy.record.editPatient })).toBeNull();
  });

  it('the Report review button is in the header only with the permission', () => {
    const { unmount } = render(<PatientRecord patient={detail} canWrite={false} />);
    expect(screen.queryByRole('button', { name: staffCopy.opd.reportReview.open })).toBeNull();
    unmount();
    render(<PatientRecord patient={detail} canWrite={false} canRaiseReportReview />);
    expect(screen.getByRole('button', { name: staffCopy.opd.reportReview.open })).toBeTruthy();
  });

  it('switches tabs; without visit data (no permission) the Visits and Bills tabs say so', () => {
    render(<PatientRecord patient={detail} formFields={formFields} canWrite={false} />);
    fireEvent.click(screen.getByRole('tab', { name: copy.record.tabVisits }));
    expect(screen.getByText(staffCopy.opd.tabs.noAccessTitle)).toBeTruthy();
    expect(screen.queryByText(copy.record.sectionDemographics)).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: copy.record.tabBills }));
    expect(screen.getByText(staffCopy.opd.tabs.noAccessTitle)).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: copy.record.tabOverview }));
    expect(screen.getByText(copy.record.sectionDemographics)).toBeTruthy();
  });
});

describe('slip page rule', () => {
  it('inlines the configured paper size and rejects unsafe values', () => {
    expect(slipPageRule('A5', '0')).toBe('@page { size: A5; margin: 0; }');
    expect(slipPageRule('A5', '5mm')).toBe('@page { size: A5; margin: 5mm; }');
    expect(slipPageRule('A5')).toBe('@page { size: A5; margin: 0; }');
    expect(slipPageRule('A4', '0; } body { display:none')).toBe('@page { size: A4; margin: 0; }');
    expect(slipPageRule('80mm 200mm')).toBe('@page { size: 80mm 200mm; margin: 0; }');
    expect(safePaperSize('A4; } body { display:none', 'A4')).toBe('A4');
    expect(slipPageRule('}')).toBe('@page { size: A4; margin: 0; }');
  });
});
