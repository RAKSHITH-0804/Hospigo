import { staffCopy } from '@/config/staff-copy';
import { indigoErrorMessage, indigoModulesErrorMessage } from './errors';

describe('indigoErrorMessage', () => {
  it('maps INDIGO_INVALID field and reason to a plain message', () => {
    expect(
      indigoErrorMessage({
        ok: false,
        status: 400,
        code: 'INDIGO_INVALID',
        field: 'moduleCodes',
        reason: 'AT_LEAST_ONE_REQUIRED',
      }),
    ).toBe(`Modules: ${staffCopy.admin.console.fieldReasons.AT_LEAST_ONE_REQUIRED}`);
  });

  it('maps taken hospital code and access code separately', () => {
    expect(
      indigoErrorMessage({
        ok: false,
        status: 409,
        code: 'INDIGO_CONFLICT',
        field: 'code',
        reason: 'TAKEN',
      }),
    ).toBe(staffCopy.admin.console.hospitalCodeTaken);
    expect(
      indigoErrorMessage({
        ok: false,
        status: 409,
        code: 'INDIGO_CONFLICT',
        field: 'branches',
        reason: 'ACCESS_CODE_TAKEN',
      }),
    ).toBe(staffCopy.admin.console.accessCodeTaken);
  });
});

describe('indigoErrorMessage: field of a branch', () => {
  it('shows the plain field name, not the path branches.0.accessCode', () => {
    const text = indigoErrorMessage({
      ok: false,
      status: 400,
      code: 'INDIGO_INVALID',
      field: 'branches.0.accessCode',
      reason: 'INVALID',
    });
    expect(text).toBe(
      `${staffCopy.admin.console.fieldLabels.accessCode}: ${staffCopy.admin.console.fieldReasons.INVALID}`,
    );
    expect(text).not.toContain('branches.0');
  });
});

describe('indigoModulesErrorMessage', () => {
  it('uses the field message for INDIGO_INVALID', () => {
    expect(
      indigoModulesErrorMessage({
        ok: false,
        status: 400,
        code: 'INDIGO_INVALID',
        field: 'moduleCodes',
        reason: 'UNKNOWN_MODULE',
      }),
    ).toContain(staffCopy.admin.console.fieldReasons.UNKNOWN_MODULE);
  });
});
