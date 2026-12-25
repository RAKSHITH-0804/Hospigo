/**
 * @jest-environment node
 */
import { ROLE_TEMPLATES } from '../../../api/src/modules/staff/staff.config';
import nextConfig from '../../next.config';
import { billingAccess, billingTabs, opdRefundsOutsideBilling, showsBillingMenu } from './billing';
import { notificationIdsFor, NOTIFICATION_SOURCES } from './notifications';
import { staffCopy } from './staff-copy';

const ALL_ON = ['OPD', 'IPD', 'PHARMACY', 'RADIOLOGY', 'BILLING'];
const tabs = (permissions: readonly string[], modules: string[] = ALL_ON) =>
  billingTabs(billingAccess(permissions, modules));
const template = (key: string) => ROLE_TEMPLATES.find((t) => t.key === key)!.permissions;

describe('who sees what in Billing', () => {
  it.each([
    ['opd.reports.read', ['collection']],
    ['opd.billing.read', ['refunds', 'bills']],
    ['ipd.refunds.approve', ['refunds']],
    ['pharmacy.sales.read', ['refunds', 'bills', 'dues']],
    ['pharmacy.credit.settle', ['dues']],
    ['radiology.bills.read', ['bills']],
  ])('%s opens %j', (permission, expected) => {
    expect(tabs([permission])).toEqual(expected);
  });

  it('gives the deposit list only to who holds BOTH the admissions and the charges right', () => {
    const lists = (permissions: string[]) => billingAccess(permissions, ALL_ON).bills.deposits;
    expect(lists(['ipd.admissions.read'])).toBe(false);
    expect(lists(['ipd.charges.read'])).toBe(false);
    expect(lists(['ipd.admissions.read', 'ipd.charges.read'])).toBe(true);
  });

  it('opens nothing for a module that is off', () => {
    const everything = [
      'opd.billing.read',
      'ipd.refunds.approve',
      'ipd.admissions.read',
      'ipd.charges.read',
      'pharmacy.sales.read',
      'radiology.bills.read',
    ];
    expect(tabs(everything, [])).toEqual([]);
    expect(billingAccess(everything, ['IPD', 'BILLING']).refunds).toEqual({
      opd: false,
      ipd: true,
      pharmacy: false,
    });
    expect(billingAccess(everything, ['RADIOLOGY', 'BILLING']).bills).toEqual({
      consultation: false,
      tests: true,
      pharmacy: false,
      deposits: false,
    });
  });

  it.each(['OPD', 'IPD', 'RADIOLOGY', 'PHARMACY'])(
    'opens the daily collection with only %s on, and not without a money module',
    (code) => {
      expect(tabs(['opd.reports.read'], [code, 'BILLING'])).toEqual(['collection']);
      expect(tabs(['opd.reports.read'], ['LAB', 'BILLING'])).toEqual([]);
    },
  );

  it('opens nothing at all without the Billing module, whatever else is on', () => {
    const rights = [
      'opd.reports.read',
      'opd.billing.read',
      'ipd.refunds.approve',
      'pharmacy.sales.read',
    ];
    const without = ALL_ON.filter((code) => code !== 'BILLING');
    expect(tabs(rights, without)).toEqual([]);
    expect(showsBillingMenu(rights, without)).toBe(false);
    expect(tabs(rights, ['BILLING'])).toEqual([]);
  });

  it.each([
    ['OPD on, Billing off', ['opd.billing.read'], ['OPD'], true],
    ['Billing on', ['opd.billing.read'], ['OPD', 'BILLING'], false],
    ['OPD off', ['opd.billing.read'], ['IPD'], false],
    ['no right', ['opd.queue.read'], ['OPD'], false],
  ])('keeps OPD refund requests outside Billing: %s', (_, permissions, modules, expected) => {
    expect(opdRefundsOutsideBilling(permissions, modules)).toBe(expected);
  });

  it('shows the menu item to Admins and reception, not to doctors, nurses or one-module people', () => {
    const shown = (key: string) => showsBillingMenu(template(key), ALL_ON);
    expect(shown('RECEPTIONIST')).toBe(true);
    expect(shown('DOCTOR')).toBe(false);
    expect(shown('NURSE')).toBe(false);
    for (const t of ROLE_TEMPLATES) {
      const own = t.permissions.length > 0;
      const only = (prefix: string) => own && t.permissions.every((p) => p.startsWith(prefix));
      if (only('pharmacy.') || only('radiology.')) {
        expect({ role: t.key, shown: shown(t.key) }).toEqual({ role: t.key, shown: false });
      }
    }
    expect(showsBillingMenu(['opd.billing.read', 'opd.reports.read'], ALL_ON)).toBe(true);
    // a pharmacist holds rights the tabs ask for, and still has only their own menu
    expect(tabs(template('PHARMACIST'))).not.toEqual([]);
    expect(showsBillingMenu(template('PHARMACIST'), ALL_ON)).toBe(false);
    expect(showsBillingMenu(['radiology.bills.read'], ALL_ON)).toBe(false);
  });

  it('every tab and list has its words', () => {
    for (const tab of tabs(['opd.reports.read', 'pharmacy.sales.read'])) {
      expect(staffCopy.billingArea.tabs[tab]).toBeTruthy();
    }
    expect(staffCopy.settings.groups.billing).toBe('Prices and numbers');
  });
});

describe('the old addresses of the two screens', () => {
  it('redirect in the app settings, so the whole query string goes with them', async () => {
    // Next passes every query parameter on to the destination of a redirect that names none of its own
    expect(await nextConfig.redirects!()).toEqual([
      { source: '/app/opd/reports', destination: '/app/billing/collection', permanent: false },
      { source: '/app/opd/refunds', destination: '/app/billing/refunds', permanent: false },
    ]);
  });

  it('the bell leads to the new address', () => {
    const ids = notificationIdsFor(['opd.refunds.approve'], ['OPD']);
    expect(ids).toEqual(['refunds']);
    expect(NOTIFICATION_SOURCES.find((s) => s.id === 'refunds')!.href).toBe('/app/billing/refunds');
  });
});
