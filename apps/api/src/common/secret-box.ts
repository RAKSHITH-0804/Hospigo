import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/** The environment key that holds the encryption key for stored credentials (a value is never printed or committed). */
export const SECRET_KEY_ENV = 'MESSAGING_SECRET_KEY';

const VERSION = 'v1';
const KEY_BYTES = 32;
const IV_BYTES = 12;

/**
 * The key from its text: 64 hex characters or the base64 of 32 bytes. Returns null when it is empty or not a key, so the
 * caller can refuse clearly. The text itself never appears in a message.
 */
export function parseSecretKey(raw: string | undefined): Buffer | null {
  const text = (raw ?? '').trim();
  if (text === '') {
    return null;
  }
  if (/^[0-9a-fA-F]{64}$/.test(text)) {
    return Buffer.from(text, 'hex');
  }
  if (/^[A-Za-z0-9+/]{43}=$/.test(text)) {
    const bytes = Buffer.from(text, 'base64');
    return bytes.length === KEY_BYTES ? bytes : null;
  }
  return null;
}

/**
 * AES-256-GCM for small secrets (a messaging account's credentials). The result is one text:
 * `v1:<iv>:<tag>:<cipher>` (base64). A wrong key or a changed text fails to open (the tag does not match).
 */
export class SecretBox {
  private constructor(private readonly key: Buffer) {}

  /** A box when the environment holds a valid key, otherwise null (no secret can then be stored or read). */
  static fromEnv(env: NodeJS.ProcessEnv = process.env): SecretBox | null {
    const key = parseSecretKey(env[SECRET_KEY_ENV]);
    return key ? new SecretBox(key) : null;
  }

  seal(plain: string): string {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return [
      VERSION,
      iv.toString('base64'),
      cipher.getAuthTag().toString('base64'),
      body.toString('base64'),
    ].join(':');
  }

  /** The plain text, or null when the text is not ours, was changed, or the key is another one. */
  open(sealed: string): string | null {
    const [version, iv, tag, body, ...extra] = sealed.split(':');
    if (version !== VERSION || !iv || !tag || body === undefined || extra.length > 0) {
      return null;
    }
    try {
      const decipher = createDecipheriv('aes-256-gcm', this.key, Buffer.from(iv, 'base64'));
      decipher.setAuthTag(Buffer.from(tag, 'base64'));
      return Buffer.concat([
        decipher.update(Buffer.from(body, 'base64')),
        decipher.final(),
      ]).toString('utf8');
    } catch {
      return null;
    }
  }
}
