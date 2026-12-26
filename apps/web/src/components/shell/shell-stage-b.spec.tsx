import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { AppShell } from '@/components/shell/app-shell';
import { UserMenu } from '@/components/shell/user-menu';
import { Menu } from '@/components/ui/menu';
import { MODULE_NAV_BY_CODE, shellNavFromEnabledModules } from '@/config/modules';
import { staffCopy } from '@/config/staff-copy';

let mockPath = '/app';
jest.mock('next/navigation', () => ({
  usePathname: () => mockPath,
  useRouter: () => ({ replace: jest.fn(), refresh: jest.fn() }),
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

const ITEMS = [
  { href: '/app', label: 'Dashboard', icon: 'dashboard' },
  { href: '/app/patients', label: 'Patients', icon: 'patients' },
  { href: '/app/opd', label: 'OPD queue', icon: 'opd' },
];

function shell(props: Partial<React.ComponentProps<typeof AppShell>> = {}) {
  return render(
    <AppShell
      title="Demo Hospital"
      workspaceHint="North Main"
      items={ITEMS}
      userDisplayName="Ada Lovelace"
      userEmail="ada@example.test"
      roleCodes={['RECEPTIONIST']}
      {...props}
    >
      <div />
    </AppShell>,
  );
}

describe('the shared Menu (keyboard)', () => {
  function Host({ disabledSecond }: { disabledSecond?: boolean }) {
    return (
      <Menu
        label="Things"
        trigger={(props) => (
          <button type="button" {...props}>
            Open
          </button>
        )}
      >
        <button type="button" role="menuitem">
          One
        </button>
        <button type="button" role="menuitem" disabled={disabledSecond}>
          Two
        </button>
        <button type="button" role="menuitem">
          Three
        </button>
      </Menu>
    );
  }

  it('opens with the Down arrow, focuses the first item, and moves with the arrows, Home and End', () => {
    render(<Host />);
    const trigger = screen.getByRole('button', { name: 'Open' });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    expect(screen.getByRole('menu', { name: 'Things' })).toBeTruthy();
    const [one, two, three] = screen.getAllByRole('menuitem');
    expect(document.activeElement).toBe(one);
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(two);
    fireEvent.keyDown(window, { key: 'End' });
    expect(document.activeElement).toBe(three);
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(one);
    fireEvent.keyDown(window, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(three);
    fireEvent.keyDown(window, { key: 'Home' });
    expect(document.activeElement).toBe(one);
  });

  it('skips a disabled item', () => {
    render(<Host disabledSecond />);
    const trigger = screen.getByRole('button', { name: 'Open' });
    fireEvent.click(trigger);
    const items = screen.getAllByRole('menuitem');
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[2]);
  });

  it('Escape closes it and gives focus back to the trigger; a click outside closes it too', () => {
    render(<Host />);
    const trigger = screen.getByRole('button', { name: 'Open' });
    fireEvent.click(trigger);
    expect(screen.getByRole('menu')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    fireEvent.click(trigger);
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('the user menu is built on it: arrows reach Sign out and Escape returns to the trigger', () => {
    render(
      <UserMenu
        displayName="Ada Lovelace"
        email="ada@example.test"
        roleCodes={['RECEPTIONIST']}
        profileHref="/app/profile"
      />,
    );
    const trigger = screen.getByRole('button', { name: staffCopy.shell.userMenuAria });
    fireEvent.click(trigger);
    const items = screen.getAllByRole('menuitem');
    expect(items).toHaveLength(2);
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(window, { key: 'End' });
    expect(document.activeElement).toBe(items[1]);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});

describe('the mobile drawer', () => {
  it('traps focus, closes with Escape, and gives focus back to the menu button', () => {
    shell();
    const opener = screen.getByRole('button', { name: staffCopy.nav.openMenu });
    opener.focus();
    fireEvent.click(opener);
    const drawer = screen.getByRole('dialog', { name: staffCopy.brand });
    expect(drawer.contains(document.activeElement)).toBe(true);
    // the page behind cannot be reached while it is open
    expect(document.querySelector('main')?.closest('[inert]')).not.toBeNull();
    const focusable = Array.from(
      drawer.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex="0"]'),
    );
    const last = focusable[focusable.length - 1]!;
    last.focus();
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(drawer.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe(focusable[0]);
    fireEvent.keyDown(drawer, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
    expect(document.querySelector('[inert]')).toBeNull();
  });

  it('choosing a link closes it', () => {
    shell();
    fireEvent.click(screen.getByRole('button', { name: staffCopy.nav.openMenu }));
    const drawer = screen.getByRole('dialog');
    fireEvent.click(within(drawer).getByRole('link', { name: 'Patients' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('top bar and sidebar', () => {
  it('shows the workspace chip with the hospital and the branch', () => {
    shell();
    const chip = document.querySelector('.shell-workspace');
    expect(chip?.textContent).toContain('Demo Hospital');
    expect(chip?.textContent).toContain('North Main');
  });

  it('shows breadcrumbs: the workspace, then the section; the workspace alone on the home page', () => {
    mockPath = '/app/opd/visits/1/consult';
    const { unmount } = shell();
    const crumbs = screen.getByRole('navigation', { name: staffCopy.kit.breadcrumbLabel });
    expect(crumbs.textContent).toContain('Demo Hospital');
    expect(within(crumbs).getByText('OPD queue').getAttribute('aria-current')).toBe('page');
    expect(within(crumbs).getByRole('link', { name: 'Demo Hospital' }).getAttribute('href')).toBe(
      '/app',
    );
    unmount();
    mockPath = '/app';
    shell();
    const home = screen.getByRole('navigation', { name: staffCopy.kit.breadcrumbLabel });
    expect(within(home).queryByRole('link')).toBeNull();
    expect(within(home).getByText('Demo Hospital').getAttribute('aria-current')).toBe('page');
  });

  it('keeps the branch chip in the top bar, beside the hospital', () => {
    shell({ branchName: 'North Main' });
    // design v1: the hospital and branch context sits towards the left of the top bar, not with the actions
    const context = document.querySelector('.shell-topbar .shell-context');
    expect(context?.textContent).toContain('Demo Hospital');
    expect(context?.textContent).toContain('North Main');
  });

  it('never shows prototype or demo wording', () => {
    shell();
    const text = document.body.textContent ?? '';
    for (const banned of ['Design reference', 'Demo workspace', 'Illustrative', 'Notifications']) {
      expect(text).not.toContain(banned);
    }
  });
});

describe('menu words and icons come from the copy file', () => {
  it('every module menu label is the copy-file word', () => {
    expect(MODULE_NAV_BY_CODE.OPD!.label).toBe(staffCopy.nav.opdQueue);
    expect(MODULE_NAV_BY_CODE.IPD!.label).toBe(staffCopy.nav.ipdWards);
    expect(MODULE_NAV_BY_CODE.PHARMACY!.label).toBe(staffCopy.nav.pharmacy);
    // the Lab placeholder left the menu: Lab tests are billed from Investigations
    expect(MODULE_NAV_BY_CODE.LAB).toBeUndefined();
    expect(shellNavFromEnabledModules([])[0]!.label).toBe(staffCopy.nav.dashboard);
  });

  it('the module menu keeps every entry: opd, ipd, pharmacy and radiology (its own page); lab and online booking are not in it', () => {
    const items = shellNavFromEnabledModules([
      { code: 'OPD', name: 'x' },
      { code: 'IPD', name: 'x' },
      { code: 'PHARMACY', name: 'x' },
      { code: 'LAB', name: 'x' },
      { code: 'RADIOLOGY', name: 'x' },
      { code: 'ONLINE_BOOKING', name: 'x' }, // an old row: ignored
    ]);
    expect(items.map((i) => i.href)).toEqual([
      '/app',
      '/app/opd',
      '/app/ipd',
      '/app/pharmacy',
      '/app/radiology',
    ]);
  });

  it('no two HQ menu items share an icon', () => {
    const layout = readFileSync(join(__dirname, '../../app/admin/layout.tsx'), 'utf8');
    const icons = [...layout.matchAll(/icon: '([a-z]+)'/g)].map((m) => m[1]);
    expect(icons.length).toBeGreaterThanOrEqual(6);
    expect(new Set(icons).size).toBe(icons.length);
  });

  it('Patients and Administration do not share an icon in the hospital menu', () => {
    const layout = readFileSync(join(__dirname, '../../app/app/layout.tsx'), 'utf8');
    const icons = [...layout.matchAll(/icon: '([a-z]+)'/g)].map((m) => m[1]);
    expect(new Set(icons).size).toBe(icons.length);
  });

  it('no file shows prototype wording (Design reference, Demo workspace, Illustrative)', () => {
    const root = join(__dirname, '../..');
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) {
          walk(full);
        } else if (/\.(ts|tsx)$/.test(name) && !/\.spec\./.test(name)) {
          const text = readFileSync(full, 'utf8');
          if (/Design reference|Demo workspace|Illustrative/.test(text)) {
            offenders.push(full);
          }
        }
      }
    };
    walk(root);
    expect(offenders).toEqual([]);
  });
});
