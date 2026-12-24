import { sameEmail } from './email-match';

describe('matching an email address', () => {
  it('escapes what the database would read as a wildcard', () => {
    expect(sameEmail('ravi_kumar@example.test')).toEqual({
      equals: 'ravi\\_kumar@example.test',
      mode: 'insensitive',
    });
    expect(sameEmail('a%b\\c@example.test').equals).toBe('a\\%b\\\\c@example.test');
  });

  it('leaves an ordinary address as it is', () => {
    expect(sameEmail('Meena.Rao@example.test').equals).toBe('Meena.Rao@example.test');
  });
});
