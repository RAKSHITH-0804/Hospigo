import { render, screen } from '@testing-library/react';
import { PatientRowActions } from '@/components/patients/patient-row-actions';
import { staffCopy } from '@/config/staff-copy';

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

jest.mock('@/lib/patients/client', () => ({
  ...jest.requireActual('@/lib/patients/client'),
  patientsApi: jest.fn(),
}));

const a = staffCopy.patients.search.actions;

describe('the action buttons of a patient row', () => {
  it('shows new visit, print and edit, each with its own label', () => {
    render(<PatientRowActions patientId="p1" name="Vasanthi Bhat" canWrite onNotice={jest.fn()} />);
    expect(
      screen.getByRole('link', { name: a.newVisit.replace('{name}', 'Vasanthi Bhat') }),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: a.print.replace('{name}', 'Vasanthi Bhat') }),
    ).toBeTruthy();
    expect(
      screen.getByRole('link', { name: a.edit.replace('{name}', 'Vasanthi Bhat') }),
    ).toBeTruthy();
  });

  it('a doctor (no write) sees only the print button', () => {
    render(
      <PatientRowActions
        patientId="p1"
        name="Vasanthi Bhat"
        canWrite={false}
        onNotice={jest.fn()}
      />,
    );
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });
});
