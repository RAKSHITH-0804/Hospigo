import { doctorLabel } from './doctor-name';

describe('doctorLabel', () => {
  it('adds the title only when the name has none', () => {
    expect(doctorLabel('Farhana Sheikh')).toBe('Dr. Farhana Sheikh');
    expect(doctorLabel('Dr. Farhana Sheikh')).toBe('Dr. Farhana Sheikh');
    expect(doctorLabel('Dr Farhana Sheikh')).toBe('Dr Farhana Sheikh');
    expect(doctorLabel('dr. suresh naik')).toBe('dr. suresh naik');
    expect(doctorLabel('  Drake Nair ')).toBe('Dr. Drake Nair');
  });
  it('leaves an empty name empty', () => {
    expect(doctorLabel('  ')).toBe('');
  });
});
