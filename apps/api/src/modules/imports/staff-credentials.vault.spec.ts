import { FakeClock } from '../../common/clock';
import { CREDENTIAL_WAIT_MS, StaffCredentialVault } from './staff-credentials.vault';

const item = {
  name: 'Kavya Shenoy',
  email: 'k@h.example.org',
  staffCode: 'STF001',
  role: 'Receptionist',
  password: 'x',
};

describe('StaffCredentialVault', () => {
  it('hands the passwords over once, to the person who made the upload only', () => {
    const clock = new FakeClock(new Date('2026-12-18T10:00:00Z'));
    const vault = new StaffCredentialVault(clock);
    vault.put('t1', 'b1', 'hq1', [item]);
    expect(vault.take('t1', 'b1', 'hq2')).toBeNull(); // another person
    expect(vault.take('t2', 'b1', 'hq1')).toBeNull(); // another hospital
    expect(vault.take('t1', 'b1', 'hq1')).toEqual([item]);
    expect(vault.take('t1', 'b1', 'hq1')).toBeNull(); // a second ask gets nothing
  });

  it('forgets them after the wait, and keeps nothing for an empty list', () => {
    const clock = new FakeClock(new Date('2026-12-18T10:00:00Z'));
    const vault = new StaffCredentialVault(clock);
    vault.put('t1', 'b1', 'hq1', [item]);
    clock.set(new Date(clock.now().getTime() + CREDENTIAL_WAIT_MS + 1));
    expect(vault.take('t1', 'b1', 'hq1')).toBeNull();
    vault.put('t1', 'b2', 'hq1', []);
    expect(vault.take('t1', 'b2', 'hq1')).toBeNull();
  });
});
