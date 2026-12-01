import { isValidAccessCode } from './indigo-console.service';

describe('isValidAccessCode (Phase 2.4 item 6)', () => {
  it('accepts printable ASCII of length 6 to 40, including mixed case and symbols', () => {
    expect(isValidAccessCode('Hubballi1')).toBe(true);
    expect(isValidAccessCode('a1b2c3')).toBe(true);
    expect(isValidAccessCode('Code!@#$%')).toBe(true);
    expect(isValidAccessCode('A'.repeat(40))).toBe(true);
  });

  it('refuses whitespace, quotes, backslash, angle brackets, short and long values', () => {
    expect(isValidAccessCode('short')).toBe(false);
    expect(isValidAccessCode('A'.repeat(41))).toBe(false);
    expect(isValidAccessCode('has space')).toBe(false);
    expect(isValidAccessCode('has"quote')).toBe(false);
    expect(isValidAccessCode("has'quote")).toBe(false);
    expect(isValidAccessCode('has\\slash')).toBe(false);
    expect(isValidAccessCode('has<angle')).toBe(false);
    expect(isValidAccessCode('has>angle')).toBe(false);
    expect(isValidAccessCode('tab\there')).toBe(false);
  });

  it('keeps existing lower-case dash codes valid', () => {
    expect(isValidAccessCode('nandavana-hubballi')).toBe(true);
    expect(isValidAccessCode('demo-north-main')).toBe(true);
  });
});
