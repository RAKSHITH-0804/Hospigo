import { render, screen } from '@testing-library/react';
import { Button, buttonVariants } from './button';

const classesOf = (value: string) => value.split(' ');

describe('a link styled as a button', () => {
  it('keeps the border colour of its variant instead of the see-through border of the base', () => {
    for (const variant of ['outline', 'danger'] as const) {
      expect(classesOf(buttonVariants({ variant }))).not.toContain('border-transparent');
    }
    expect(classesOf(buttonVariants({ variant: 'outline' }))).toContain(
      'border-[var(--button-border)]',
    );
    // a filled button has no border of its own, so the base one stays
    expect(classesOf(buttonVariants({ variant: 'default' }))).toContain('border-transparent');
  });

  it('carries exactly the classes a real button does', () => {
    render(
      <Button variant="outline" size="sm">
        Open
      </Button>,
    );
    expect(screen.getByRole('button').className).toBe(
      buttonVariants({ variant: 'outline', size: 'sm' }),
    );
  });
});
