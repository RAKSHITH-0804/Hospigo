import { readFileSync } from 'node:fs';
import { join } from 'node:path';

type Item = {
  name: string;
  item?: Item[];
  event?: Array<{ listen: string; script: { exec: string[] } }>;
  request?: { header: Array<{ key: string; value: string }> };
};

const file = join(
  __dirname,
  '../../../../../postman/collections/hospigo-batch3-hq-console.postman_collection.json',
);
const text = readFileSync(file, 'utf8');
const collection = JSON.parse(text) as {
  item: Item[];
  variable: Array<{ key: string; value: string }>;
};
const requests = (items: Item[]): Item[] => items.flatMap((i) => (i.item ? requests(i.item) : [i]));

describe('the Batch 3 Postman collection (profile photo, activity log, HQ data upload)', () => {
  it('holds no token, no password and no key; every password is a variable from the environment', () => {
    expect(text).not.toMatch(/eyJ/);
    expect(text).not.toMatch(/Bearer [^{]/);
    for (const name of ['superPassword', 'staffPassword', 'indigoPassword']) {
      expect(text).toContain(`{{${name}}}`);
    }
    expect(JSON.stringify(collection.variable)).not.toMatch(/password|secret|token/i);
    expect(text).not.toMatch(/localhost/);
  });

  it('every request checks its answer, and a signed-in request names a collection variable for its token', () => {
    const list = requests(collection.item);
    expect(list.length).toBeGreaterThan(40);
    for (const r of list) {
      expect(
        r.event?.some((e) => e.listen === 'test' && e.script.exec.join('').includes('pm.')),
      ).toBe(true);
      for (const h of r.request!.header.filter((x) => x.key === 'Authorization')) {
        expect(h.value).toMatch(/^Bearer \{\{t[A-Za-z]+\}\}$/);
      }
    }
  });

  it('has the five folders of the batch, in order', () => {
    expect(collection.item.map((f) => f.name)).toEqual([
      '0 Setup',
      '1 Profile photo',
      '2 Activity log (hospital)',
      '3 Activity log (HQ)',
      '4 HQ data upload',
      '5 HQ users and HQ staff',
    ]);
  });
});
