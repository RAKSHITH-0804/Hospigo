import { isAllowedIpdCall } from './routes';

describe('the Inpatient calls a browser may make', () => {
  it('passes the listed calls with their ids', () => {
    expect(isAllowedIpdCall('GET', ['bed-board'])?.path).toBe('/ipd/bed-board');
    expect(isAllowedIpdCall('POST', ['wards', 'bulk'])?.path).toBe('/ipd/wards/bulk');
    expect(isAllowedIpdCall('PUT', ['beds', 'abc12345'])?.path).toBe('/ipd/beds/abc12345');
    expect(isAllowedIpdCall('GET', ['admissions'])?.query).toContain('q');
    expect(isAllowedIpdCall('GET', ['admissions'])?.query).toContain('billing');
    expect(isAllowedIpdCall('GET', ['room-rates'])?.path).toBe('/ipd/room-rates');
    expect(isAllowedIpdCall('POST', ['room-rates'])).toBeNull();
    expect(isAllowedIpdCall('POST', ['admissions', 'abc12345', 'transfer'])).not.toBeNull();
    expect(isAllowedIpdCall('PUT', ['admissions', 'abc12345', 'details'])).not.toBeNull();
    expect(isAllowedIpdCall('POST', ['admissions', 'abc12345', 'cancel'])).not.toBeNull();
    expect(isAllowedIpdCall('GET', ['admissions', 'abc12345', 'account'])).not.toBeNull();
    expect(isAllowedIpdCall('POST', ['charges', 'abc12345', 'reverse'])).not.toBeNull();
    expect(isAllowedIpdCall('POST', ['discounts', 'abc12345', 'reverse'])).not.toBeNull();
    expect(isAllowedIpdCall('GET', ['deposit-options'])?.path).toBe('/ipd/deposit-options');
    expect(isAllowedIpdCall('POST', ['admissions', 'abc12345', 'deposits'])).not.toBeNull();
    expect(isAllowedIpdCall('POST', ['admissions', 'abc12345', 'refund-requests'])).not.toBeNull();
    expect(isAllowedIpdCall('GET', ['refund-requests'])?.path).toBe('/ipd/refund-requests');
    expect(isAllowedIpdCall('POST', ['refund-requests', 'abc12345', 'approve'])).not.toBeNull();
    expect(isAllowedIpdCall('POST', ['refund-requests', 'abc12345', 'reject'])).not.toBeNull();
    expect(isAllowedIpdCall('PUT', ['visit-fees', 'abc12345'])).not.toBeNull();
    expect(isAllowedIpdCall('GET', ['admissions', 'abc12345', 'tally'])).not.toBeNull();
    expect(isAllowedIpdCall('POST', ['tally', 'sign'])).not.toBeNull();
    expect(isAllowedIpdCall('GET', ['tally', 'unsigned'])).not.toBeNull();
    expect(isAllowedIpdCall('POST', ['tally', 'abc12345', 'reverse'])).not.toBeNull();
    expect(isAllowedIpdCall('POST', ['tally', 'abc12345', 'take-back'])).not.toBeNull();
    // the receipt is read by the print page on the server, never by the browser
    expect(isAllowedIpdCall('GET', ['receipts', 'abc12345', 'print'])).toBeNull();
    expect(isAllowedIpdCall('POST', ['admissions', 'abc12345', 'admitted-time'])).not.toBeNull();
  });

  it('passes the procedure item calls, and nothing that would delete one', () => {
    expect(isAllowedIpdCall('GET', ['procedure-items'])).not.toBeNull();
    expect(isAllowedIpdCall('GET', ['procedure-items', 'movable'])?.query).toEqual(['q']);
    expect(isAllowedIpdCall('GET', ['procedure-items', 'abc12345', 'prices'])).not.toBeNull();
    expect(isAllowedIpdCall('POST', ['procedure-items'])).not.toBeNull();
    expect(isAllowedIpdCall('PUT', ['procedure-items', 'abc12345'])).not.toBeNull();
    expect(isAllowedIpdCall('POST', ['procedure-items', 'abc12345', 'prices'])).not.toBeNull();
    expect(isAllowedIpdCall('POST', ['procedure-items', 'abc12345', 'move'])).not.toBeNull();
    expect(isAllowedIpdCall('POST', ['procedure-items', 'abc12345', 'remove'])).toBeNull();
    expect(isAllowedIpdCall('PUT', ['procedure-items', 'abc12345', 'prices'])).toBeNull();
  });

  it.each([
    ['GET', ['categories']],
    ['POST', ['setup']],
    ['PUT', ['beds', '..']],
    ['PUT', ['beds', 'abc/../../settings']],
    ['POST', ['wards', 'abc12345', 'delete']],
    ['GET', ['..', 'patients']],
    ['GET', []],
  ] as const)('refuses %s %j', (method, segments) => {
    expect(isAllowedIpdCall(method, segments)).toBeNull();
  });
});

describe('the deposit receipts list', () => {
  it('passes only the search and the page, and only for reading', () => {
    expect(isAllowedIpdCall('GET', ['deposit-receipts'])).toEqual({
      path: '/ipd/deposit-receipts',
      query: ['q', 'page'],
    });
    expect(isAllowedIpdCall('POST', ['deposit-receipts'])).toBeNull();
  });
});
