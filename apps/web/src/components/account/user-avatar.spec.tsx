import { fireEvent, render } from '@testing-library/react';
import { UserAvatar } from '@/components/account/user-avatar';

describe('UserAvatar', () => {
  it('shows the initials without a photo', () => {
    const { container } = render(<UserAvatar name="Asha Rao" kind="HOSPITAL" userId="u1" />);
    expect(container.textContent).toBe('AR');
    expect(container.querySelector('img')).toBeNull();
  });

  it('shows the private photo address of a hospital person, and of an HQ person', () => {
    const a = render(
      <UserAvatar name="Asha Rao" kind="HOSPITAL" userId="u1" photoVersion="abc123" />,
    );
    expect(a.container.querySelector('img')?.getAttribute('src')).toBe(
      '/api/staff/photo/u1?v=abc123',
    );
    const b = render(<UserAvatar name="Ravi K" kind="HQ" userId="h1" photoVersion="v9" />);
    expect(b.container.querySelector('img')?.getAttribute('src')).toBe(
      '/api/staff/indigo/me/photo/h1?v=v9',
    );
  });

  it('falls back to the initials when the photo cannot be loaded', () => {
    const { container } = render(
      <UserAvatar name="Asha Rao" kind="HOSPITAL" userId="u1" photoVersion="abc123" />,
    );
    fireEvent.error(container.querySelector('img')!);
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toBe('AR');
  });
});
