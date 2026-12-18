import { render, screen } from '@testing-library/react';
import { HqSection } from '@/components/admin/hq-section';

describe('HqSection', () => {
  it('is a box with a heading, a one-line description and the content', () => {
    render(
      <HqSection title="Starter masters" description="One line.">
        <p>body</p>
      </HqSection>,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Starter masters' })).toBeTruthy();
    expect(screen.getByText('One line.')).toBeTruthy();
    expect(screen.getByText('body').closest('.hq-form-card')).toBeTruthy();
  });
});
