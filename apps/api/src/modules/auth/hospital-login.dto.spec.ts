import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { HospitalLoginDto } from './dto/hospital-login.dto';

/** Every email produced by apps/api/prisma/seeds/dev-tenants.ts (hyphenated domains). */
const SEEDED_EMAILS = [
  'anil.kulkarni@lakeshore.example.org',
  'meera.iyer@lakeshore.example.org',
  'suresh.patil@lakeshore.example.org',
  'divya.nambiar@lakeshore.example.org',
  'vikram.singh@greenfield.example.org',
  'pooja.joshi@greenfield.example.org',
  'ravi.kumar@greenfield.example.org',
  'anita.desai@greenfield.example.org',
] as const;

describe('HospitalLoginDto email validation for seed accounts', () => {
  it('accepts every seeded hospital email (hyphenated domains)', async () => {
    for (const email of SEEDED_EMAILS) {
      const dto = plainToInstance(HospitalLoginDto, {
        accessCode: 'lakeshore-main',
        email,
        password: 'placeholder-not-checked',
      });
      const errors = await validate(dto);
      expect(errors).toEqual([]);
    }
  });

  it('rejects underscore domain that class-validator IsEmail does not allow', async () => {
    const dto = plainToInstance(HospitalLoginDto, {
      accessCode: 'lakeshore-main',
      email: 'staff@demo_north.example.test',
      password: 'placeholder-not-checked',
    });
    const errors = await validate(dto);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some((e) => e.property === 'email')).toBe(true);
  });
});
