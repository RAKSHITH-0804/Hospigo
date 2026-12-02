import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
import { render, screen } from '@testing-library/react';
import { staffCopy } from '@/config/staff-copy';

const notFound = jest.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
});
jest.mock('next/navigation', () => ({ notFound: () => notFound() }));
jest.mock('next/link', () => {
  return function Link({
    href,
    children,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) {
    return (
      <a href={href} {...props}>
        {children}
      </a>
    );
  };
});

const env = process.env as Record<string, string | undefined>;

describe('the kit gallery page (development only)', () => {
  const original = env.NODE_ENV;
  afterEach(() => {
    env.NODE_ENV = original;
    notFound.mockClear();
  });

  it('answers not found in a production build', async () => {
    env.NODE_ENV = 'production';
    const { default: Page } = await import('./page.dev');
    await expect(Page()).rejects.toThrow('NEXT_NOT_FOUND');
    expect(notFound).toHaveBeenCalled();
  });

  it('renders the gallery in development, with every state label', async () => {
    env.NODE_ENV = 'development';
    const { default: Page } = await import('./page.dev');
    render(await Page());
    expect(
      screen.getByRole('heading', { level: 1, name: staffCopy.kit.gallery.title }),
    ).toBeTruthy();
    for (const section of [
      staffCopy.kit.gallery.sectionButtons,
      staffCopy.kit.gallery.sectionFields,
      staffCopy.kit.gallery.sectionOverlays,
      staffCopy.kit.gallery.sectionStates,
    ]) {
      expect(screen.getByRole('heading', { name: section })).toBeTruthy();
    }
    for (const state of [
      staffCopy.kit.gallery.stateHover,
      staffCopy.kit.gallery.stateFocus,
      staffCopy.kit.gallery.stateDisabled,
      staffCopy.kit.gallery.stateError,
      staffCopy.kit.gallery.stateLoading,
      staffCopy.kit.gallery.stateEmpty,
    ]) {
      expect(screen.getAllByText(state).length).toBeGreaterThan(0);
    }
  });

  it('is a page only outside production: the dev extension is left out of the production list', () => {
    const config = readFileSync(join(__dirname, '../../../../next.config.ts'), 'utf8');
    const match = config.match(
      /process\.env\.NODE_ENV === 'production'\s*\?\s*\[([^\]]*)\]\s*:\s*\[([^\]]*)\]/,
    );
    expect(match).not.toBeNull();
    expect(match![1]).not.toContain('dev.tsx');
    expect(match![2]).toContain('dev.tsx');
  });

  it('is not linked from any menu or navigation file', () => {
    const root = join(__dirname, '../../..');
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) {
          walk(full);
        } else if (/\.(ts|tsx)$/.test(name) && !/\.spec\./.test(name) && !full.includes('dev')) {
          if (readFileSync(full, 'utf8').includes('/dev/kit')) {
            offenders.push(full);
          }
        }
      }
    };
    walk(root);
    expect(offenders).toEqual([]);
  });
});
