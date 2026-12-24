import { randomBytes } from 'node:crypto';
import { SECRET_KEY_ENV, SecretBox, parseSecretKey } from './secret-box';

const hexKey = (): string => randomBytes(32).toString('hex');

describe('SecretBox', () => {
  it('seals and opens a text, and the sealed text does not contain it', () => {
    const box = SecretBox.fromEnv({ [SECRET_KEY_ENV]: hexKey() })!;
    const sealed = box.seal('account-credential-value');
    expect(sealed.startsWith('v1:')).toBe(true);
    expect(sealed).not.toContain('account-credential-value');
    expect(box.open(sealed)).toBe('account-credential-value');
  });

  it('seals the same text differently each time', () => {
    const box = SecretBox.fromEnv({ [SECRET_KEY_ENV]: hexKey() })!;
    expect(box.seal('x')).not.toBe(box.seal('x'));
  });

  it('does not open with another key or after a change', () => {
    const a = SecretBox.fromEnv({ [SECRET_KEY_ENV]: hexKey() })!;
    const b = SecretBox.fromEnv({ [SECRET_KEY_ENV]: hexKey() })!;
    const sealed = a.seal('secret');
    expect(b.open(sealed)).toBeNull();
    const parts = sealed.split(':');
    parts[3] = Buffer.from('tampered-bytes').toString('base64');
    expect(a.open(parts.join(':'))).toBeNull();
    expect(a.open('not a sealed text')).toBeNull();
  });

  it('accepts 64 hex characters or 32 bytes of base64, and refuses anything else or nothing', () => {
    expect(parseSecretKey(hexKey())).toHaveLength(32);
    expect(parseSecretKey(randomBytes(32).toString('base64'))).toHaveLength(32);
    expect(parseSecretKey('')).toBeNull();
    expect(parseSecretKey(undefined)).toBeNull();
    expect(parseSecretKey('too-short')).toBeNull();
    expect(SecretBox.fromEnv({})).toBeNull();
  });
});
