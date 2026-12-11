import { render, screen } from '@testing-library/react';
import { VitalsSummary } from '@/components/opd/vitals-summary';
import { staffCopy } from '@/config/staff-copy';

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const copy = staffCopy.opd.clinical.consult;
const readings = [
  { code: 'bp', name: 'Blood pressure', value: '130/84', unit: 'mmHg', outOfRange: false },
  { code: 'pulse', name: 'Pulse', value: '80', unit: 'bpm', outOfRange: true },
] as never;

describe('the vitals band', () => {
  it('shows a tile for each reading with the label above the value, and the record action', () => {
    render(<VitalsSummary readings={readings} editHref="/app/opd/visits/v1/vitals" />);
    const tiles = document.querySelectorAll('.consult-vitals-tile');
    expect(tiles).toHaveLength(2);
    const labels = tiles[0]!.querySelectorAll('span');
    expect(labels[0]!.textContent).toBe('Blood pressure');
    expect(labels[1]!.textContent).toBe('130/84 mmHg');
    expect(screen.getByRole('link', { name: copy.vitalsEdit }).getAttribute('href')).toBe(
      '/app/opd/visits/v1/vitals',
    );
    expect(tiles[1]!.getAttribute('data-out-of-range')).toBe('true');
  });

  it('has no record action for a person who may not record vitals', () => {
    render(<VitalsSummary readings={readings} />);
    expect(screen.queryByRole('link', { name: copy.vitalsEdit })).toBeNull();
  });
});
