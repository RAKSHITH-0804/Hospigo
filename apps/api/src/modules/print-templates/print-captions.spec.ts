import { FIELD_CAPTIONS } from './print-layout';
import { PRINT_DOC_TYPES, PRINT_EXTRA_FIELDS, PRINT_FIELDS } from './print-template.rules';

describe('print field captions', () => {
  it('every printable field of every document has a plain caption (a raw key must never print)', () => {
    const missing: string[] = [];
    for (const doc of PRINT_DOC_TYPES) {
      const all = [...PRINT_FIELDS[doc], ...(PRINT_EXTRA_FIELDS[doc] ?? [])];
      for (const field of all) {
        if (!FIELD_CAPTIONS[field]) {
          missing.push(`${doc}.${field}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
