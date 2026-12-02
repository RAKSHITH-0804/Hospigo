import { readFileSync } from 'fs';
import { join } from 'path';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AuthLayout } from '@/components/auth/auth-layout';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import LoginPage from './page';

const replace = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace, refresh: jest.fn() }),
}));

const copy = staffCopy.auth;
const originalFetch = global.fetch;

function answer(status: number, body: unknown = {}) {
  global.fetch = jest.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }) as unknown as typeof fetch;
}

function fill(values: { code?: string; email: string; password: string }) {
  fireEvent.change(screen.getByLabelText(copy.accessCode), {
    target: { value: values.code ?? '' },
  });
  fireEvent.change(screen.getByLabelText(copy.email), { target: { value: values.email } });
  fireEvent.change(screen.getByLabelText(copy.password), { target: { value: values.password } });
}

beforeEach(() => replace.mockReset());
afterEach(() => {
  global.fetch = originalFetch;
});

describe('sign-in page (stage d)', () => {
  it('every field has a label tied to it (htmlFor) so it can be reached by its label', () => {
    render(<LoginPage />);
    for (const name of [copy.accessCode, copy.email, copy.password]) {
      const input = screen.getByLabelText(name);
      expect(input.id).not.toBe('');
      expect(document.querySelector(`label[for="${input.id}"]`)).not.toBeNull();
    }
  });

  it('an error is announced, tied to the fields (aria-describedby, aria-invalid) and takes focus', async () => {
    answer(401);
    render(<LoginPage />);
    fill({ code: 'north-main', email: 'a@b.test', password: 'wrong' });
    fireEvent.click(screen.getByRole('button', { name: copy.signIn }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(sessionConfig.errorInvalidCredentials);
    const email = screen.getByLabelText(copy.email);
    const password = screen.getByLabelText(copy.password);
    const holder = document.getElementById('login-error')!;
    expect(holder.contains(alert)).toBe(true);
    expect(email.getAttribute('aria-describedby')).toBe('login-error');
    expect(password.getAttribute('aria-describedby')).toBe('login-error');
    expect(email.getAttribute('aria-invalid')).toBe('true');
    await waitFor(() => expect(document.activeElement).toBe(holder));
  });

  it('a wrong access code and a wrong password give the very same message (nothing is revealed)', async () => {
    const messages: string[] = [];
    for (const values of [
      { code: 'no-such-code', email: 'a@b.test', password: 'whatever' },
      { code: 'north-main', email: 'a@b.test', password: 'wrong-password' },
    ]) {
      answer(401);
      const { unmount } = render(<LoginPage />);
      fill(values);
      fireEvent.click(screen.getByRole('button', { name: copy.signIn }));
      messages.push((await screen.findByRole('alert')).textContent ?? '');
      unmount();
    }
    expect(messages[0]).toBe(messages[1]);
    expect(messages[0]).toContain(sessionConfig.errorInvalidCredentials);
  });

  it('a rate limit (429) has its own message, and a failure keeps the form usable', async () => {
    answer(429);
    render(<LoginPage />);
    fill({ code: 'north-main', email: 'a@b.test', password: 'x' });
    fireEvent.click(screen.getByRole('button', { name: copy.signIn }));
    expect((await screen.findByRole('alert')).textContent).toContain(
      sessionConfig.errorRateLimited,
    );
    expect((screen.getByRole('button', { name: copy.signIn }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });

  it('the password eye shows and hides what was typed and is a keyboard-reachable button', () => {
    render(<LoginPage />);
    const password = screen.getByLabelText(copy.password) as HTMLInputElement;
    expect(password.type).toBe('password');
    const eye = screen.getByRole('button', { name: staffCopy.field.showPassword });
    expect(eye.tagName).toBe('BUTTON');
    fireEvent.click(eye);
    expect(password.type).toBe('text');
    fireEvent.click(screen.getByRole('button', { name: staffCopy.field.hidePassword }));
    expect(password.type).toBe('password');
  });

  it('keeps the Forgot password link and sends a person who must change the password to that page', async () => {
    answer(200, { mustChangePassword: true });
    render(<LoginPage />);
    expect(screen.getByRole('link', { name: copy.forgotLink }).getAttribute('href')).toBe(
      sessionConfig.forgotPasswordPath,
    );
    fill({ code: 'north-main', email: 'a@b.test', password: 'x' });
    fireEvent.submit(screen.getByRole('button', { name: copy.signIn }).closest('form')!);
    await waitFor(() => expect(replace).toHaveBeenCalledWith(sessionConfig.changePasswordPath));
  });
});

describe('the shared auth frame (stage d)', () => {
  it('shows the Hospigo brand and no hospital or tenant name', () => {
    render(
      <AuthLayout>
        <p>form</p>
      </AuthLayout>,
    );
    const text = document.body.textContent ?? '';
    expect(text).toContain(staffCopy.brand);
    expect(text).toContain(copy.brandTagline);
    for (const banned of ['Demo', 'Clinic', 'Hospital One', 'Design reference', 'Illustrative']) {
      expect(text).not.toContain(banned);
    }
    expect(document.querySelector('svg.auth-pulse')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('reset and activate are one shared component, and every auth page uses the shared frame', () => {
    const app = join(__dirname, '..');
    const read = (file: string) => readFileSync(join(app, file), 'utf8');
    expect(read('reset-password/page.tsx')).toContain('PasswordLinkForm');
    expect(read('activate/page.tsx')).toContain('PasswordLinkForm');
    for (const file of [
      'login/page.tsx',
      'forgot-password/page.tsx',
      'change-password/page.tsx',
      'patient/login/patient-login-form.tsx',
    ]) {
      expect(read(file)).toContain('AuthLayout');
    }
  });
});
