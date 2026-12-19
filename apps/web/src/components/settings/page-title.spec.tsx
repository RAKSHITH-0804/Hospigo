import { render, screen } from '@testing-library/react';
import { CardHeading, PageTitleProvider } from '@/components/settings/page-title';
import { SettingBlock } from '@/components/settings/setting-block';
import { Checkbox } from '@/components/ui/checkbox';
import { InputField } from '@/components/ui/field';
import { FormGrid } from '@/components/ui/form-blocks';

describe('CardHeading on a page of the same name', () => {
  it('is kept for screen readers but not shown a second time', () => {
    render(
      <PageTitleProvider title="Billing rules">
        <CardHeading className="x">Billing rules</CardHeading>
        <CardHeading className="x">Other card</CardHeading>
      </PageTitleProvider>,
    );
    expect(screen.getByRole('heading', { name: 'Billing rules' }).className).toContain(
      'visually-hidden',
    );
    expect(screen.getByRole('heading', { name: 'Other card' }).className).not.toContain(
      'visually-hidden',
    );
  });

  it('is shown normally outside a Settings page', () => {
    render(<CardHeading>Billing rules</CardHeading>);
    expect(screen.getByRole('heading', { name: 'Billing rules' }).className).not.toContain(
      'visually-hidden',
    );
  });

  it('applies to a SettingBlock too', () => {
    render(
      <PageTitleProvider title="Tests">
        <SettingBlock title="Tests" description="Every test.">
          <p>body</p>
        </SettingBlock>
      </PageTitleProvider>,
    );
    expect(screen.getByRole('heading', { name: 'Tests' }).className).toContain('visually-hidden');
    expect(screen.getByText('Every test.')).toBeTruthy();
  });
});

describe('form building blocks', () => {
  it('a field marks its label, control and hint so a form grid can align them in rows', () => {
    const { container } = render(
      <FormGrid>
        <InputField label="Name" hint="A hint" />
      </FormGrid>,
    );
    const shell = container.querySelector('.form-grid > .field-shell')!;
    expect(shell.querySelector('.field-shell-label')).toBeTruthy();
    expect(shell.querySelector('.field-hint')!.textContent).toBe('A hint');
  });

  it('a checkbox is named by its label and described by its hint', () => {
    render(<Checkbox label="Allow it" hint="Off by default." />);
    const box = screen.getByRole('checkbox', { name: 'Allow it' });
    expect(box.getAttribute('aria-describedby')).toBeTruthy();
    expect(document.getElementById(box.getAttribute('aria-describedby')!)!.textContent).toBe(
      'Off by default.',
    );
  });
});
