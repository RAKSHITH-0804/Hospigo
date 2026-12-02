import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import AdminLayout from './layout';

jest.mock('next/navigation', () => ({
  usePathname: () => '/admin',
  useRouter: () => ({ replace: jest.fn(), refresh: jest.fn() }),
}));

jest.mock('@/lib/auth/guards', () => ({
  requireKind: jest.fn(async () => ({
    id: 'u1',
    displayName: 'HQ User',
    email: 'hq@example.test',
    kind: 'HQ',
    hospitalName: null,
    activeBranchId: null,
    activeBranchName: null,
    roleCodes: [],
    mustChangePassword: false,
    branches: [],
    enabledModules: [],
    permissions: [],
  })),
}));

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

describe('admin layout', () => {
  it('marks Hospitals as the current sidebar page', async () => {
    const layout = await AdminLayout({ children: <p>Content</p> });
    render(layout);
    const current = screen
      .getAllByRole('link', { name: 'Hospitals' })
      .filter((link) => link.getAttribute('aria-current') === 'page');
    expect(current.length).toBeGreaterThan(0);
  });
});
