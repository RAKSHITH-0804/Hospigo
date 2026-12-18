import { render, screen } from '@testing-library/react';
import { HospitalTermsTable } from '@/components/admin/hospital-terms-table';
import { staffCopy } from '@/config/staff-copy';

const get = jest.fn();
jest.mock('@/lib/indigo/library', () => ({ getTerms: (...a: unknown[]) => get(...a) }));

const copy = staffCopy.admin.hq;

beforeEach(() => jest.resetAllMocks());

describe('HQ hospital page: Terminology tab', () => {
  it('lists the term, the standard wording and this hospital wording, and links to the editor', async () => {
    get.mockResolvedValue({ ok: true, data: { items: { patient: 'Client' } } });
    render(<HospitalTermsTable hospitalId="h1" canRead />);
    expect(await screen.findByText('Client')).toBeTruthy();
    expect(get).toHaveBeenCalledWith('h1');
    expect(screen.getByText(copy.termsColOwn)).toBeTruthy();
    expect(screen.getAllByText(copy.termsSame).length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: copy.termsEdit }).getAttribute('href')).toBe(
      '/admin/terminology',
    );
  });

  it('does not call the API without the Terminology permission', () => {
    render(<HospitalTermsTable hospitalId="h1" canRead={false} />);
    expect(get).not.toHaveBeenCalled();
    expect(screen.getByText(copy.termsNoAccess)).toBeTruthy();
  });

  it('says so when the words cannot be loaded', async () => {
    get.mockResolvedValue({ ok: false });
    render(<HospitalTermsTable hospitalId="h1" canRead />);
    expect(await screen.findByRole('alert')).toBeTruthy();
  });
});
