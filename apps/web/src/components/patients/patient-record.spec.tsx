import fs from 'fs';
import path from 'path';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { PatientRecord } from '@/components/patients/patient-record';
import { staffCopy } from '@/config/staff-copy';
import { safePaperSize, slipPageRule } from '@/lib/patients/format';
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
    expect(screen.getByText('+91 70000 00039')).toBeTruthy();
  });

  it('shows the header like the design: avatar with initials, name, and UHID, gender, age and phone in one line', () => {
    render(<PatientRecord patient={detail} formFields={formFields} canWrite />);
    expect(screen.getByRole('img', { name: /Mock Alpha/ }).textContent).toBe('MA');
    expect(screen.getByRole('heading', { name: 'Mock Alpha' })).toBeTruthy();
    const line = screen.getByText('NREG0001 · Female · 36 y · +91 98765 43210');
    // on a narrow screen the line wraps between facts, never inside the phone number
    expect(line.textContent).toContain('+91\u00a098765\u00a043210');
  });

  it('the overview cards sit in a grid: 3 columns wide, 2 medium, 1 narrow; the visits table spans two', () => {
    render(<PatientRecord patient={detail} formFields={formFields} canWrite />);
    expect(screen.getByTestId('patient-overview').className).toBe('overview-grid');
    const css = fs.readFileSync(path.join(__dirname, '../../app/kit.css'), 'utf8');
    expect(css).toMatch(
      /@media \(width >= 64rem\) \{\s*\.overview-grid \{\s*grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)/,
    );
    expect(css).toMatch(/\.overview-card-wide \{\s*grid-column: span 2/);
    expect(css).toMatch(
      /\.overview-facts \{[^}]*repeat\(auto-fit, minmax\(min\(100%, 9\.5rem\), 1fr\)\)/,
    );
  });

  it('links to edit (write only); one Print menu replaces the slip and card buttons', () => {
    const { unmount } = render(<PatientRecord patient={detail} formFields={formFields} canWrite />);
    expect(screen.getByRole('link', { name: copy.record.editAction }).getAttribute('href')).toBe(
      '/app/patients/p1/edit',
    );
    expect(screen.getByRole('button', { name: copy.printMenu.trigger })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /slip|card/i })).toBeNull();
    unmount();
    render(<PatientRecord patient={detail} formFields={formFields} canWrite={false} />);
    expect(screen.queryByRole('link', { name: copy.record.editAction })).toBeNull();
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
