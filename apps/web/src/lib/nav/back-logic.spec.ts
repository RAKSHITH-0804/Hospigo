/**
 * @jest-environment node
 */
import { readdirSync, statSync } from 'fs';
import { join, relative } from 'path';
import { BACK_RULES, fallbackParent, hasNoBack } from '@/config/back-routes';
import { MAX_HISTORY, backTarget, recordPage } from './back-logic';

describe('Back button history', () => {
  it('goes to the last different page opened in this visit', () => {
    let stack: string[] = [];
    stack = recordPage(stack, '/app/patients', false);
    stack = recordPage(stack, '/app/patients/p1', false);
    expect(backTarget(stack, '/app/patients/p1')).toBe('/app/patients');
    stack = recordPage(stack, '/app/patients/p1/edit', false);
    expect(backTarget(stack, '/app/patients/p1/edit')).toBe('/app/patients/p1');
  });

  it('after Back the history is cut at that page, so the next Back goes one step further, not back and forth', () => {
    let stack = ['/app', '/app/patients', '/app/patients/p1'];
    stack = recordPage(stack, '/app/patients', true);
    expect(stack).toEqual(['/app', '/app/patients']);
    expect(backTarget(stack, '/app/patients')).toBe('/app');
  });

  it('the same page twice in a row is one entry; the list is capped', () => {
    expect(recordPage(['/app/opd'], '/app/opd', false)).toEqual(['/app/opd']);
    let stack: string[] = [];
    for (let i = 0; i < MAX_HISTORY + 20; i += 1) {
      stack = recordPage(stack, `/app/patients/p${i}`, false);
    }
    expect(stack.length).toBe(MAX_HISTORY);
  });

  it('a page opened directly (no earlier page) goes to its parent', () => {
    expect(backTarget(['/app/opd/visits/v1/consult'], '/app/opd/visits/v1/consult')).toBe(
      '/app/opd',
    );
    expect(backTarget(['/admin/hospitals/h1'], '/admin/hospitals/h1')).toBe('/admin');
    expect(backTarget(['/app/patients/p1/edit'], '/app/patients/p1/edit')).toBe('/app/patients');
    expect(backTarget(['/app/opd/visits/v1/tests'], '/app/opd/visits/v1/tests')).toBe('/app/opd');
  });

  it('the two home pages have no Back button', () => {
    expect(backTarget(['/app'], '/app')).toBeNull();
    expect(backTarget(['/app/opd', '/app'], '/app')).toBeNull();
    expect(backTarget(['/admin'], '/admin')).toBeNull();
    expect(hasNoBack('/app/')).toBe(true);
  });

  it('never points at the page itself and never leaves the app', () => {
    for (const path of [
      '/app/opd',
      '/app/patients/new',
      '/app/settings/vitals',
      '/app/administration/staff',
      '/admin/library/t1',
      '/admin/onboard',
    ]) {
      const target = backTarget([path], path);
      expect(target).not.toBe(path);
      expect(target === null || target.startsWith('/app') || target.startsWith('/admin')).toBe(
        true,
      );
    }
  });

  it('a settings page goes back to the hub, or to the page the person came from', () => {
    const page = '/app/settings/prices';
    expect(backTarget([page], page)).toBe('/app/settings');
    expect(backTarget(['/app/settings', '/app/settings/tests', page], page)).toBe('/app/settings');
    expect(backTarget(['/app/pharmacy', page], page)).toBe('/app/pharmacy');
    expect(backTarget(['/app/settings'], '/app/settings')).toBe('/app');
  });

  it('Back between settings pages and the hub does not bounce', () => {
    // a settings page opened from the search, then another one: the hub was never visited
    let stack = recordPage([], '/app/patients', false);
    stack = recordPage(stack, '/app/settings/prices', false);
    stack = recordPage(stack, '/app/settings/tests', false);
    expect(backTarget(stack, '/app/settings/tests')).toBe('/app/settings');
    stack = recordPage(stack, '/app/settings', true);
    expect(backTarget(stack, '/app/settings')).toBe('/app/patients');
    stack = recordPage(stack, '/app/patients', true);
    expect(stack).toEqual(['/app/patients']);
    // opened directly: from the hub there is only the parent page
    expect(backTarget(['/app/settings/prices', '/app/settings'], '/app/settings')).toBe('/app');
  });

  it('Back from a page whose parent is also its own earlier page does not bounce', () => {
    let stack = recordPage([], '/app/opd', false);
    stack = recordPage(stack, '/app/opd/visits/v1/consult', false);
    expect(backTarget(stack, '/app/opd/visits/v1/consult')).toBe('/app/opd');
    stack = recordPage(stack, '/app/opd', true);
    expect(backTarget(stack, '/app/opd')).toBe('/app');
  });
});

/** Every page route of the shell apps has a rule; the pages outside the shell are listed with the reason. */
describe('Back rules cover every page route', () => {
  const APP_ROOT = join(__dirname, '../../app');
  const routes: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) {
        walk(full);
      } else if (name === 'page.tsx' || name === 'page.dev.tsx') {
        const route =
          '/' +
          relative(APP_ROOT, dir)
            .replace(/\\/g, '/')
            .replace(/\[[^\]]+\]/g, 'x');
        routes.push(route === '/.' ? '/' : route);
      }
    }
  };
  walk(APP_ROOT);

  /** Pages that do not render inside the shell, so they never have the button. */
  const OUTSIDE_SHELL = new Set([
    '/',
    '/login',
    '/forgot-password',
    '/reset-password',
    '/change-password',
    '/activate',
    '/patient',
    '/patient/login',
    '/book/x',
    '/dev/kit',
  ]);

  /**
   * Direct printing: the pages under /print are bare documents loaded in a hidden frame. They are not part of the
   * app, not in any menu and not in any back route; no link points at them.
   */
  const PRINT_ONLY = routes.filter((r) => r.startsWith('/print'));

  it('the print-only pages have no back rule and no link into them', () => {
    expect(PRINT_ONLY.length).toBeGreaterThanOrEqual(5);
    for (const route of PRINT_ONLY) {
      expect(fallbackParent(route)).toBeNull();
      expect(BACK_RULES.some(([pattern]) => pattern.test(route))).toBe(false);
    }
  });

  it('finds the page routes (51 before the kit gallery)', () => {
    expect(routes.length).toBeGreaterThanOrEqual(51);
  });

  it.each(routes.filter((r) => !OUTSIDE_SHELL.has(r) && !r.startsWith('/print')))(
    '%s has a rule',
    (route) => {
      expect(route.startsWith('/app') || route.startsWith('/admin')).toBe(true);
      const parent = fallbackParent(route);
      expect(hasNoBack(route) || parent !== null).toBe(true);
      if (parent) {
        expect(parent).not.toBe(route);
        expect(routes.some((r) => r === parent)).toBe(true);
      }
    },
  );

  it('only the two home pages have no button', () => {
    const none = routes.filter(
      (r) => (r.startsWith('/app') || r.startsWith('/admin')) && hasNoBack(r),
    );
    expect(none.sort()).toEqual(['/admin', '/app']);
    expect(BACK_RULES.filter(([, parent]) => parent === null).length).toBe(2);
  });
});
