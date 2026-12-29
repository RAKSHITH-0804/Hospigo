import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { PatientLookup } from '@/components/patients/patient-lookup';
import { PATIENT_LOOKUP_SIZE, patientsWebConfig } from '@/config/patients';
import { staffCopy } from '@/config/staff-copy';
import type { PatientListItem } from '@/lib/patients/types';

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

const copy = staffCopy.patients.form;

const person = (id: string, name: string): PatientListItem =>
  ({ id, name, uhid: `U-${id}`, gender: 'F', ageYears: 26 }) as unknown as PatientListItem;

describe('PatientLookup (beside the registration form)', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('lists the latest patients from the page, each a link to the record, without calling the API', () => {
    const fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
    render(<PatientLookup recent={[person('p1', 'Asha Rao')]} />);
    expect(screen.getByRole('link', { name: /Asha Rao/ }).getAttribute('href')).toBe(
      '/app/patients/p1',
    );
    expect(screen.getByRole('link', { name: copy.lookupViewAll }).getAttribute('href')).toBe(
      '/app/patients',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('searches after the delay; clearing the box brings the latest patients back', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        items: [person('p2', 'Vikram Nair')],
        total: 1,
        page: 1,
        pageSize: 6,
      }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;
    render(<PatientLookup recent={[person('p1', 'Asha Rao')]} />);
    const box = screen.getByRole('searchbox', { name: copy.lookupLabel });
    fireEvent.change(box, { target: { value: 'vik' } });
    await act(async () => {
      jest.advanceTimersByTime(patientsWebConfig.searchDebounceMs);
    });
    expect(String(fetchMock.mock.calls[0]![0])).toContain(`pageSize=${PATIENT_LOOKUP_SIZE}`);
    expect(String(fetchMock.mock.calls[0]![0])).toContain('q=vik');
    expect(screen.getByRole('link', { name: /Vikram Nair/ })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Asha Rao/ })).toBeNull();
    fireEvent.change(box, { target: { value: '' } });
    expect(screen.getByRole('link', { name: /Asha Rao/ })).toBeTruthy();
  });

  it('says so when there is nobody to list', () => {
    render(<PatientLookup recent={[]} />);
    expect(screen.getByRole('status').textContent).toBe(copy.lookupNone);
  });
});
