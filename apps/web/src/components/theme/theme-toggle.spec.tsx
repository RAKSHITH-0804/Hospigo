import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'fs';
import { join } from 'path';
import { AuthLayout } from '@/components/auth/auth-layout';
import { PublicFrame } from '@/components/shell/public-frame';
import { ThemeToggle } from '@/components/theme/theme-toggle';
import { staffCopy } from '@/config/staff-copy';
import { themeConfig } from '@/config/theme';
import { themeInitScript } from '@/lib/theme/theme';

const root = () => document.documentElement;
const themeOnPage = () => root().getAttribute(themeConfig.attribute);

let deviceIsDark = false;
let deviceListeners: Array<() => void> = [];
let storageListeners: EventListener[] = [];

beforeEach(() => {
  deviceIsDark = false;
  deviceListeners = [];
  storageListeners = [];
  window.localStorage.clear();
  root().removeAttribute(themeConfig.attribute);
  window.matchMedia = jest.fn().mockImplementation(() => ({
    get matches() {
      return deviceIsDark;
    },
    addEventListener: (_type: string, listener: () => void) => deviceListeners.push(listener),
  }));
  const add = window.addEventListener.bind(window);
  jest.spyOn(window, 'addEventListener').mockImplementation((type, listener, options) => {
    if (type === 'storage') {
      storageListeners.push(listener as EventListener);
    }
    add(type, listener, options);
  });
});

afterEach(() => {
  for (const listener of storageListeners) {
    window.removeEventListener('storage', listener);
  }
  jest.restoreAllMocks();
});

/** Runs the script of the root layout the way the browser does. */
const runScript = () => new Function(themeInitScript())();

const otherTabChose = (value: string) => {
  window.localStorage.setItem(themeConfig.storageKey, value);
  window.dispatchEvent(new StorageEvent('storage', { key: themeConfig.storageKey }));
};

describe('theme script (before first paint)', () => {
  it('follows the device while nothing is stored', () => {
    runScript();
    expect(themeOnPage()).toBe('light');

    deviceIsDark = true;
    act(() => deviceListeners.forEach((listener) => listener()));
    expect(themeOnPage()).toBe('dark');
  });

  it('prefers the stored choice to the device', () => {
    deviceIsDark = true;
    window.localStorage.setItem(themeConfig.storageKey, 'light');
    runScript();
    expect(themeOnPage()).toBe('light');

    act(() => deviceListeners.forEach((listener) => listener()));
    expect(themeOnPage()).toBe('light');
  });

  it('ignores a stored value it does not know', () => {
    deviceIsDark = true;
    window.localStorage.setItem(themeConfig.storageKey, 'purple');
    runScript();
    expect(themeOnPage()).toBe('dark');
  });

  it('still sets a theme when storage is blocked', () => {
    deviceIsDark = true;
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    runScript();
    expect(themeOnPage()).toBe('dark');
  });

  it('follows a choice made in another tab, and no other key', () => {
    runScript();
    otherTabChose('dark');
    expect(themeOnPage()).toBe('dark');

    window.localStorage.setItem(themeConfig.storageKey, 'light');
    window.dispatchEvent(new StorageEvent('storage', { key: 'something.else' }));
    expect(themeOnPage()).toBe('dark');
  });
});

describe('theme switch', () => {
  it('switches the page, remembers the choice and says whether dark is on', async () => {
    runScript();
    render(<ThemeToggle />);
    const toggle = () => screen.getByRole('switch', { name: staffCopy.theme.darkMode });
    expect(toggle().getAttribute('aria-checked')).toBe('false');
    expect(toggle().title).toBe(staffCopy.theme.toDark);

    fireEvent.click(toggle());
    expect(themeOnPage()).toBe('dark');
    expect(window.localStorage.getItem(themeConfig.storageKey)).toBe('dark');
    await waitFor(() => expect(toggle().getAttribute('aria-checked')).toBe('true'));
    expect(toggle().title).toBe(staffCopy.theme.toLight);

    fireEvent.click(toggle());
    expect(themeOnPage()).toBe('light');
    expect(window.localStorage.getItem(themeConfig.storageKey)).toBe('light');
  });

  it('shows the theme the page already has, also when another tab changes it', async () => {
    window.localStorage.setItem(themeConfig.storageKey, 'dark');
    runScript();
    render(<ThemeToggle />);
    const toggle = screen.getByRole('switch', { name: staffCopy.theme.darkMode });
    expect(toggle.getAttribute('aria-checked')).toBe('true');

    act(() => otherTabChose('light'));
    await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('false'));
  });
});

describe('where the switch is', () => {
  it('is on the sign-in pages and on the public frame', () => {
    const auth = render(<AuthLayout>form</AuthLayout>);
    expect(screen.getByRole('switch', { name: staffCopy.theme.darkMode })).toBeTruthy();
    auth.unmount();

    render(<PublicFrame>page</PublicFrame>);
    expect(screen.getByRole('switch', { name: staffCopy.theme.darkMode })).toBeTruthy();
  });

  it('is in the shared top bar, and the root layout runs the script in the head', () => {
    const source = (file: string) => readFileSync(join(__dirname, '../..', file), 'utf8');
    expect(source('components/shell/app-shell.tsx')).toContain('<ThemeToggle />');
    const layout = source('app/layout.tsx');
    expect(layout).toContain('suppressHydrationWarning');
    expect(layout).toMatch(/<head>\s*<script[^>]*themeInitScript\(\)[\s\S]*<\/head>/);
  });
});
