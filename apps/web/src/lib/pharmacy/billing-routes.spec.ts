import { BILLING_RULES, billingQueryOf, matchBillingRoute } from './billing-routes';

describe('the allow-list of the Pharmacy billing route handler', () => {
  it('lets the listed routes through and names the API path', () => {
    expect(matchBillingRoute('GET', ['home-summary'])).toEqual({
      apiPath: '/pharmacy/home-summary',
    });
    expect(matchBillingRoute('POST', ['sales'])).toEqual({ apiPath: '/pharmacy/sales' });
    expect(matchBillingRoute('POST', ['sales', 'quote'])).toEqual({
      apiPath: '/pharmacy/sales/quote',
    });
    expect(matchBillingRoute('GET', ['sales', 'abc123', 'print-data'])).toEqual({
      apiPath: '/pharmacy/sales/abc123/print-data',
    });
    expect(matchBillingRoute('POST', ['sales', 'abc123', 'returns'])?.apiPath).toBe(
      '/pharmacy/sales/abc123/returns',
    );
    expect(matchBillingRoute('PATCH', ['profile', 'licences', 'L1'])?.apiPath).toBe(
      '/pharmacy/profile/licences/L1',
    );
    expect(matchBillingRoute('GET', ['reports', 'gst-summary'])?.download).toBeUndefined();
  });

  it('marks the two Excel downloads', () => {
    expect(matchBillingRoute('GET', ['dues', 'export'])?.download?.fileName).toBe(
      'pharmacy-dues.xlsx',
    );
    expect(
      matchBillingRoute('GET', ['reports', 'gst-summary', 'export'])?.download?.contentType,
    ).toContain('spreadsheetml');
  });

  it('refuses everything else: other methods, other paths, odd characters, too deep, dots, empty', () => {
    const no = (m: string, p: string[]) =>
      expect({ m, p, hit: matchBillingRoute(m, p) }).toEqual({ m, p, hit: null });
    no('DELETE', ['sales']);
    no('PUT', ['sales']);
    no('GET', []);
    no('GET', ['medicines']);
    no('GET', ['stock', 'overview']);
    no('GET', ['sales', '..', 'x']);
    no('GET', ['sales', '.']);
    no('GET', ['sales', 'a b']);
    no('GET', ['sales', 'a%2fb']);
    no('GET', ['sales', 'x'.repeat(65)]);
    no('GET', ['sales', 'a', 'print-data', 'extra', 'more']);
    no('GET', ['profile', 'x', 'licences']);
    no('POST', ['dues', 'export']);
    no('GET', ['reports', 'unknown']);
    no('POST', ['shifts', 'current']);
  });

  it('has no rule that allows a delete, and every write method is one of POST, PUT, PATCH', () => {
    expect(BILLING_RULES.every((r) => ['GET', 'POST', 'PUT', 'PATCH'].includes(r.method))).toBe(
      true,
    );
  });

  it('forwards only the known query keys with short plain values (never a branch or a hospital)', () => {
    expect(
      billingQueryOf(
        'http://x/y?q=abc&page=2&branchId=evil&tenantId=evil&from=2026-12-01&empty=&status=PAID',
      ),
    ).toEqual({ q: 'abc', page: '2', from: '2026-12-01', status: 'PAID' });
    expect(billingQueryOf(`http://x/y?q=${'a'.repeat(101)}`)).toEqual({});
  });
});
