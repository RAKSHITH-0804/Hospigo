import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { PatientForm } from '@/components/patients/patient-form';
import { staffCopy } from '@/config/staff-copy';
import { buildPatientBody, emptyValues, valuesFromDetail } from '@/lib/patients/payload';
import type { FormConfigField, PatientDetail } from '@/lib/patients/types';

const pushMock = jest.fn();

// A fixed hospital day, so the ages worked out from a date of birth are the same on every run.
jest.mock('@/lib/dates/calendar', () => ({
  ...jest.requireActual('@/lib/dates/calendar'),
  hospitalTodayIso: () => '2026-12-10',
}));

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, replace: jest.fn(), refresh: jest.fn() }),
}));

jest.mock('next/link', () => {
  return function Link({
    href,
    children,
    ...props
  }: {
    href: string;
    children: ReactNode;
    [key: string]: unknown;
  }) {
    return (
      <a href={href} {...props}>
        {children}
      </a>
    );
  };
});

const form = staffCopy.patients.form;
const fetchMock = jest.fn();

function jsonResponse(body: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => body };
}

const standard = (
  key: string,
  label: string,
  required = false,
  sortOrder = 0,
  section = 'PERSONAL',
): FormConfigField => ({
  key,
  label,
  dataType: key === 'date_of_birth' ? 'DATE' : 'TEXT',
  required,
  sortOrder,
  section,
});

const config: { fields: FormConfigField[] } = {
  fields: [
    standard('name', 'Full name', true, 0, 'PERSONAL'),
    standard('gender', 'Gender', false, 1, 'PERSONAL'),
    standard('date_of_birth', 'Date of birth', true, 2, 'PERSONAL'),
    standard('phone', 'Phone', true, 3, 'CONTACT'),
    standard('email', 'Email', false, 4, 'CONTACT'),
    standard('address_street', 'Street', false, 5, 'ADDRESS'),
    standard('address_cross', 'Cross', false, 6, 'ADDRESS'),
    standard('address_area', 'Area', false, 7, 'ADDRESS'),
    standard('address_city', 'City', false, 8, 'ADDRESS'),
    standard('address_state', 'State', false, 9, 'ADDRESS'),
    standard('address_pincode', 'PIN code', false, 10, 'ADDRESS'),
    {
      code: 'title',
      label: 'Title',
      dataType: 'DROPDOWN',
      required: false,
      sortOrder: 100,
      section: 'RELATIVE',
      options: [
        { id: 'opt-mr', label: 'Mr', sortOrder: 0 },
        { id: 'opt-ms', label: 'Ms', sortOrder: 1 },
      ],
    },
    {
      code: 'notes',
      label: 'Notes',
      dataType: 'TEXT',
      required: false,
      sortOrder: 101,
      section: 'OTHER',
    },
    {
      code: 'score',
      label: 'Score',
      dataType: 'NUMBER',
      required: false,
      sortOrder: 102,
      section: 'OTHER',
    },
    {
      code: 'since',
      label: 'Since',
      dataType: 'DATE',
      required: false,
      sortOrder: 103,
      section: 'OTHER',
    },
    {
      code: 'agree',
      label: 'Agreed',
      dataType: 'CHECKBOX',
      required: false,
      sortOrder: 104,
      section: 'OTHER',
    },
  ],
};

const detail: PatientDetail = {
  id: 'p1',
  uhid: 'NREG0001',
  name: 'Mock Alpha',
  gender: 'F',
  dateOfBirth: '1990-01-15T00:00:00.000Z',
  ageYears: 36,
  dobIsEstimated: false,
  phone: '+919876543210',
  email: 'alpha@example.test',
  addressStreet: null,
  addressCross: null,
  addressArea: null,
  addressCity: 'Mockville',
  addressState: null,
  addressPincode: null,
  registeredBranchId: 'b1',
  isActive: true,
  customFieldValues: [{ code: 'title', optionId: 'opt-ms', optionLabel: 'Ms' }],
};

function field(label: string): HTMLInputElement {
  return screen.getByLabelText(new RegExp(`^${label}`)) as HTMLInputElement;
}

function dobBox(): HTMLInputElement {
  return screen.getByLabelText(new RegExp(`^${form.dateOfBirth}`)) as HTMLInputElement;
}

function ageBox(): HTMLInputElement {
  return screen.getByTestId('patient-age') as HTMLInputElement;
}

/** Types a birth date as dd-mm-yyyy. */
function pickDob(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  const typed = `${String(d).padStart(2, '0')}-${String(m).padStart(2, '0')}-${y}`;
  fireEvent.change(dobBox(), { target: { value: typed } });
}

function type(label: string, value: string) {
  fireEvent.change(field(label), { target: { value } });
}

type Handler = (init?: RequestInit) => ReturnType<typeof jsonResponse>;

function mockRoutes(routes: Record<string, Handler>) {
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const path = String(url).split('?')[0];
    const handler = routes[`${method} ${path}`] ?? routes[`${method} ${url}`];
    if (!handler) {
      throw new Error(`unexpected fetch ${method} ${url}`);
    }
    return handler(init);
  });
}

function bodyOf(call: unknown[]): Record<string, unknown> {
  return JSON.parse((call[1] as RequestInit).body as string) as Record<string, unknown>;
}

function postCalls() {
  return fetchMock.mock.calls.filter(
    (call) => (call[1] as RequestInit | undefined)?.method === 'POST',
  );
}

function fillRequired() {
  type(form.name, 'Mock Alpha');
  pickDob('1990-01-15');
  type(form.phone, '9876543210');
}

describe('PatientForm (register)', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    pushMock.mockReset();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  async function renderRegister(routes: Record<string, Handler> = {}) {
    mockRoutes({
      'GET /api/staff/patients/form-config': () => jsonResponse(config),
      'GET /api/staff/patients/uhid/next': () => jsonResponse({ nextUhidPreview: '2627/00418' }),
      ...routes,
    });
    render(<PatientForm mode="register" title="Register patient" backHref="/app/patients" />);
    await screen.findByLabelText(/^Full name/);
  }

  it('builds the three blocks from form-config: Patient details, Address, Relation details (nothing collapsed)', async () => {
    await renderRegister();
    const headings = Array.from(document.querySelectorAll('.patient-form-section-title')).map(
      (h) => h.textContent,
    );
    expect(headings).toEqual([form.sectionPatient, form.sectionAddress, form.sectionKinReference]);
    expect(screen.queryByRole('button', { name: /relative details/i })).toBeNull();
    // the hospital's own relative and reference fields are there at once
    expect(field('Title')).toBeTruthy();
    expect(field('Notes')).toBeTruthy();
  });

  it('the age hint tells staff to type the age only when the date of birth is not known', async () => {
    await renderRegister();
    const hint = document.getElementById(ageBox().getAttribute('aria-describedby') ?? '');
    expect(hint?.textContent).toBe('Type it only if the date of birth is not known.');
    expect(form.ageHint).toBe('Type it only if the date of birth is not known.');
  });

  it('renders required asterisks from form-config and +91 phone prefix', async () => {
    await renderRegister();
    expect(screen.getByLabelText(/^Full name/).getAttribute('aria-required')).toBe('true');
    expect(screen.getByLabelText(form.phonePrefixAria).textContent).toBe('+91');
    expect(field(form.phone).getAttribute('maxLength')).toBe('10');
    expect(field(form.phone).getAttribute('inputMode')).toBe('numeric');
  });

  it('strips non-digits from phone and pincode including paste', async () => {
    await renderRegister();
    type(form.phone, '98a76-5432x10extra');
    expect(field(form.phone).value).toBe('9876543210');
    type(form.addressPincode, '56ab0001');
    expect(field(form.addressPincode).value).toBe('560001');
  });

  it('marks all invalid fields at once with a summary count and does not post', async () => {
    await renderRegister();
    fireEvent.click(screen.getByRole('button', { name: form.submitRegister }));
    expect(screen.getByText(/fields need attention/)).toBeTruthy();
    expect(screen.getAllByRole('alert').length).toBeGreaterThan(1);
    expect(postCalls()).toHaveLength(0);
    await waitFor(() => expect(document.activeElement).toBe(field(form.name)));
  });

  it('posts date of birth only, addresses and custom values, then opens the record', async () => {
    await renderRegister({
      'POST /api/staff/patients': () => jsonResponse({ id: 'new1', uhid: 'NREG0009' }),
    });
    type(form.name, '  Mock Gamma ');
    fireEvent.change(field(form.gender), { target: { value: 'F' } });
    pickDob('1990-01-15');
    type(form.phone, '9876543210');
    type(form.addressStreet, '1 Test Street');
    type(form.addressArea, 'Mock Area');
    fireEvent.change(field(form.addressState), { target: { value: 'Karnataka' } });
    fireEvent.change(field(form.addressCity), { target: { value: 'Hubballi' } });
    type(form.addressPincode, '560001');
    fireEvent.change(field('Title'), { target: { value: 'opt-mr' } });
    type('Score', '7');
    type('Notes', 'Walk-in');
    type('Since', '2020-02-02');
    fireEvent.click(screen.getByRole('button', { name: form.submitRegister }));

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/app/patients/new1'));
    const call = postCalls()[0] as unknown[];
    expect(call[0]).toBe('/api/staff/patients');
    const body = bodyOf(call);
    expect(body).toEqual({
      name: 'Mock Gamma',
      gender: 'F',
      dateOfBirth: '1990-01-15',
      phone: '9876543210',
      addressStreet: '1 Test Street',
      addressArea: 'Mock Area',
      addressCity: 'Hubballi',
      addressState: 'Karnataka',
      addressPincode: '560001',
      customFieldValues: [
        { code: 'title', optionId: 'opt-mr' },
        { code: 'notes', valueText: 'Walk-in' },
        { code: 'score', valueNumber: 7 },
        { code: 'since', valueDate: '2020-02-02' },
      ],
    });
    expect('ageYears' in body).toBe(false);
  });

  it('Phone is the first field, and the address runs Address line 1, Address line 2, State, City, Pincode', async () => {
    await renderRegister();
    const labels = Array.from(document.querySelectorAll('.patient-form-section label'))
      .map((l) => l.textContent ?? '')
      .filter((t) =>
        /^(Phone|Full name|Gender|Email|State|City|Address line 1|Address line 2|Pincode)/.test(t),
      )
      .map((t) => t.replace(/[ *].*$/, '').replace(/\s+/g, ' '));
    expect(labels.indexOf('Phone')).toBe(0);
    const address = ['Address', 'Address', 'State', 'City', 'Pincode'];
    const tail = labels.slice(labels.indexOf('Address'));
    expect(tail.slice(0, 5)).toEqual(address);
    expect(screen.queryByLabelText(form.addressCross)).toBeNull();
  });

  it('the City list follows the State: it starts empty and disabled, then lists that state only', async () => {
    await renderRegister();
    const city = field(form.addressCity) as unknown as HTMLSelectElement;
    expect(city.disabled).toBe(true);
    fireEvent.change(field(form.addressState), { target: { value: 'Karnataka' } });
    expect(city.disabled).toBe(false);
    const options = Array.from(city.options).map((o) => o.value);
    expect(options).toContain('Hubballi');
    expect(options).toContain('Mangaluru');
    expect(options).not.toContain('Chennai');
    fireEvent.change(city, { target: { value: 'Hubballi' } });
    fireEvent.change(field(form.addressState), { target: { value: 'Tamil Nadu' } });
    // changing the state clears the city, and the new list is that state's
    expect(city.value).toBe('');
    expect(Array.from(city.options).map((o) => o.value)).toContain('Chennai');
    expect(Array.from(city.options).map((o) => o.value)).not.toContain('Hubballi');
  });

  it('shows Already registered? with Open record and New visit when the phone matches a patient', async () => {
    await renderRegister({
      'GET /api/staff/patients': () =>
        jsonResponse({
          items: [
            {
              id: 'p9',
              uhid: '2627/00416',
              name: 'Vasanthi Bhat',
              gender: 'F',
              dateOfBirth: null,
              ageYears: 58,
              dobIsEstimated: false,
              phone: '9845778899',
              registeredBranchId: 'b1',
              isActive: true,
            },
          ],
          total: 1,
          page: 1,
          pageSize: 5,
        }),
    });
    expect(screen.queryByTestId('patient-already-panel')).toBeNull();
    type(form.phone, '9845778899');
    const panel = await screen.findByTestId('patient-already-panel');
    expect(panel.textContent).toContain('Vasanthi Bhat');
    expect(
      screen.getByRole('link', { name: 'Open the record of Vasanthi Bhat' }).getAttribute('href'),
    ).toBe('/app/patients/p9');
    expect(
      screen
        .getByRole('link', { name: 'Start a new visit for Vasanthi Bhat' })
        .getAttribute('href'),
    ).toBe('/app/patients/p9/visits/new');
    expect(screen.getByText(form.alreadyOne)).toBeTruthy();
  });

  it('shows no panel for a phone that nobody has', async () => {
    await renderRegister({
      'GET /api/staff/patients': () => jsonResponse({ items: [], total: 0, page: 1, pageSize: 5 }),
    });
    type(form.phone, '9000000000');
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(1));
    expect(screen.queryByTestId('patient-already-panel')).toBeNull();
  });

  it('with no date of birth the age is typed in years and only the age is sent', async () => {
    await renderRegister({
      'POST /api/staff/patients': () => jsonResponse({ id: 'new2', uhid: 'NREG0010' }),
    });
    // no toggle: both boxes are there side by side
    expect(screen.queryByRole('button', { name: /^(Age|Date of birth)$/ })).toBeNull();
    expect(dobBox().value).toBe('');
    expect(ageBox().readOnly).toBe(false);
    type(form.name, 'Mock Delta');
    type(form.phone, '9876543210');
    fireEvent.change(ageBox(), { target: { value: '4a2' } });
    expect(ageBox().value).toBe('42');
    fireEvent.click(screen.getByRole('button', { name: form.submitRegister }));
    await waitFor(() => expect(pushMock).toHaveBeenCalled());
    const body = bodyOf(postCalls()[0] as unknown[]);
    expect(body.ageYears).toBe(42);
    expect('dateOfBirth' in body).toBe(false);
    expect('ageMonths' in body).toBe(false);
  });

  it('the typed digits of the date of birth become dd-mm-yyyy (dd/mm/yyyy too)', async () => {
    await renderRegister();
    fireEvent.change(dobBox(), { target: { value: '10052006' } });
    expect(dobBox().value).toBe('10-05-2006');
    fireEvent.change(dobBox(), { target: { value: '1' } });
    expect(dobBox().value).toBe('1');
    fireEvent.change(dobBox(), { target: { value: '100' } });
    expect(dobBox().value).toBe('10-0');
    fireEvent.change(dobBox(), { target: { value: '10/05/2006' } });
    expect(dobBox().value).toBe('10-05-2006');
  });

  it('a valid date of birth works the age out live as "20 y 7 m 0 d" and the age box is read-only', async () => {
    await renderRegister();
    pickDob('2006-05-10');
    expect(ageBox().value).toBe('20 y 7 m 0 d');
    expect(ageBox().readOnly).toBe(true);
    expect(ageBox().getAttribute('aria-readonly')).toBe('true');
    // another date changes the age at once
    pickDob('2026-12-10');
    expect(ageBox().value).toBe('0 y 0 m 0 d');
    // half a date: no age yet, still not editable
    fireEvent.change(dobBox(), { target: { value: '1005' } });
    expect(ageBox().value).toBe('');
    expect(ageBox().readOnly).toBe(true);
    // clearing the date gives the age box back
    fireEvent.change(dobBox(), { target: { value: '' } });
    expect(ageBox().readOnly).toBe(false);
  });

  it('a date of birth is sent as a date, never together with an age', async () => {
    await renderRegister({
      'POST /api/staff/patients': () => jsonResponse({ id: 'new5', uhid: 'NREG0013' }),
    });
    fireEvent.change(ageBox(), { target: { value: '30' } });
    fillRequired();
    fireEvent.click(screen.getByRole('button', { name: form.submitRegister }));
    await waitFor(() => expect(pushMock).toHaveBeenCalled());
    const body = bodyOf(postCalls()[0] as unknown[]);
    expect(body.dateOfBirth).toBe('1990-01-15');
    expect('ageYears' in body).toBe(false);
  });

  it('refuses a date of birth in the future, a date that does not exist, and half a date; nothing is posted', async () => {
    await renderRegister();
    type(form.name, 'Mock Zeta');
    type(form.phone, '9876543210');
    for (const [typed, message] of [
      ['11122026', form.fieldErrorDobFuture],
      ['31022020', form.fieldErrorDobInvalid],
      ['1005', form.fieldErrorDobInvalid],
    ] as const) {
      fireEvent.change(dobBox(), { target: { value: typed } });
      fireEvent.click(screen.getByRole('button', { name: form.submitRegister }));
      expect(await screen.findByText(message)).toBeTruthy();
      expect(dobBox().getAttribute('aria-invalid')).toBe('true');
    }
    expect(postCalls()).toHaveLength(0);
  });

  it('needs the date of birth or the age', async () => {
    await renderRegister();
    type(form.name, 'Mock Eta');
    type(form.phone, '9876543210');
    fireEvent.click(screen.getByRole('button', { name: form.submitRegister }));
    expect(await screen.findByText(form.fieldErrorAgeOrDobRequired)).toBeTruthy();
    expect(postCalls()).toHaveLength(0);
  });

  it('the Next UHID box shows the number the next patient will get, with its note, and reads it again after a registration', async () => {
    let reads = 0;
    await renderRegister({
      'GET /api/staff/patients/uhid/next': () => {
        reads += 1;
        return jsonResponse({ nextUhidPreview: reads === 1 ? '2627/00418' : '2627/00419' });
      },
      'POST /api/staff/patients': () => jsonResponse({ id: 'new6', uhid: '2627/00418' }),
    });
    const box = await screen.findByTestId('next-uhid');
    expect(box.textContent).toContain(form.nextUhidLabel);
    expect(box.textContent).toContain(form.nextUhidNote);
    expect(screen.getByTestId('next-uhid-value').textContent).toBe('2627/00418');
    fillRequired();
    fireEvent.click(screen.getByRole('button', { name: form.submitRegister }));
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/app/patients/new6'));
    await waitFor(() =>
      expect(screen.getByTestId('next-uhid-value').textContent).toBe('2627/00419'),
    );
  });

  it('no Next UHID box when the number cannot be read, and none when editing', async () => {
    await renderRegister({
      'GET /api/staff/patients/uhid/next': () => jsonResponse({ code: 'FORBIDDEN' }, 403),
    });
    await waitFor(() =>
      expect(fetchMock.mock.calls.some((c) => String(c[0]).includes('/uhid/next'))).toBe(true),
    );
    expect(screen.queryByTestId('next-uhid')).toBeNull();
  });

  it('shows the registration date, today, read-only', async () => {
    await renderRegister();
    const date = screen.getByLabelText(form.registrationDate) as HTMLInputElement;
    expect(date.value).toBe('10-12-2026');
    expect(date.readOnly).toBe(true);
  });

  it('the fields come from the hospital settings: the design order, and a field the hospital does not have is not there', async () => {
    const custom = (
      code: string,
      label: string,
      section: string,
      sortOrder: number,
      dataType = 'TEXT',
      options?: string[],
    ): FormConfigField => ({
      code,
      label,
      dataType,
      required: false,
      sortOrder,
      section,
      ...(options
        ? { options: options.map((o, i) => ({ id: `${code}-${i}`, label: o, sortOrder: i })) }
        : {}),
    });
    const designConfig = {
      fields: [
        ...config.fields.filter((f) => f.key),
        custom('title', 'Title', 'PERSONAL', 100, 'DROPDOWN', ['Mr.', 'Mrs.']),
        custom('relation_type', 'Relation', 'RELATIVE', 101, 'DROPDOWN', ['S/o', 'D/o']),
        custom('relative_name', 'Relative name', 'RELATIVE', 102),
        custom('consultant', 'Consultant', 'RELATIVE', 103),
        custom('referred_by', 'Referred by', 'OTHER', 104),
        custom('category', 'Category', 'OTHER', 105, 'DROPDOWN', ['General']),
        custom('organisation', 'Organisation', 'OTHER', 106),
        // no Staff number: this hospital switched it off
      ],
    };
    mockRoutes({
      'GET /api/staff/patients/form-config': () => jsonResponse(designConfig),
      'GET /api/staff/patients/uhid/next': () => jsonResponse({ nextUhidPreview: '2627/00418' }),
    });
    render(<PatientForm mode="register" title="Register patient" backHref="/app/patients" />);
    await screen.findByLabelText(/^Full name/);
    const order = (sectionIndex: number) =>
      Array.from(
        document.querySelectorAll('.patient-form-section')[sectionIndex]!.querySelectorAll('label'),
      ).map((l) => (l.textContent ?? '').replace(/\s*\*$/, '').trim());
    expect(order(0)).toEqual([
      'Phone',
      'Title',
      'Full name',
      'Gender',
      'Date of birth',
      'Age',
      'Email',
      'Registration date',
    ]);
    expect(order(2)).toEqual([
      'Relation',
      'Relative name',
      'Consultant',
      'Referred by',
      'Category',
      'Organisation',
    ]);
    expect(screen.queryByLabelText(/^Staff number/)).toBeNull();
    // the two long lines first (whole rows), then the three short fields share a row
    expect(order(1)).toEqual(['Address line 1', 'Address line 2', 'State', 'City', 'Pincode']);
    // the design's column spans
    const span = (label: string) =>
      screen
        .getByLabelText(new RegExp(`^${label}`))
        .closest('.patient-form-cell')
        ?.getAttribute('data-span');
    expect(
      [
        'Phone',
        'Title',
        'Full name',
        'Gender',
        'Relative name',
        'Consultant',
        'Address line 1',
        'Address line 2',
      ].map(span),
    ).toEqual(['3', '2', '4', '3', '5', '4', '6', '9']);
  });

  it('maps API fieldErrors for built-in, custom.<code> and ageYears', async () => {
    await renderRegister({
      'POST /api/staff/patients': () =>
        jsonResponse(
          {
            code: 'UNKNOWN',
            fieldErrors: {
              phone: 'INVALID',
              'custom.title': 'REQUIRED',
              ageYears: 'AGE_AND_DOB_BOTH',
            },
          },
          400,
        ),
    });
    fillRequired();
    fireEvent.click(screen.getByRole('button', { name: form.submitRegister }));
    expect(await screen.findByText(form.fieldErrorInvalid)).toBeTruthy();
    expect(screen.getByText(form.fieldErrorAgeAndDobBoth)).toBeTruthy();
    expect(await screen.findByLabelText(/^Title/)).toBeTruthy();
    expect(screen.getByText(form.fieldErrorRequired)).toBeTruthy();
  });

  it('shows an inline duplicate panel and re-posts with confirmDuplicate', async () => {
    let attempt = 0;
    await renderRegister({
      'POST /api/staff/patients': () => {
        attempt += 1;
        return attempt === 1
          ? jsonResponse(
              {
                code: 'POSSIBLE_DUPLICATE',
                matches: [{ id: 'p1', uhid: 'NREG0001', name: 'Mock Alpha' }],
              },
              409,
            )
          : jsonResponse({ id: 'new3', uhid: 'NREG0011' });
      },
    });
    fillRequired();
    fireEvent.click(screen.getByRole('button', { name: form.submitRegister }));

    expect(await screen.findByText(staffCopy.patients.duplicate.title)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'NREG0001' }).getAttribute('href')).toBe(
      '/app/patients/p1',
    );
    expect(pushMock).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole('button', { name: staffCopy.patients.duplicate.registerAnyway }),
    );
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/app/patients/new3'));
    expect(bodyOf(postCalls()[1] as unknown[]).confirmDuplicate).toBe(true);
  });

  it('dismisses the duplicate panel on cancel', async () => {
    await renderRegister({
      'POST /api/staff/patients': () =>
        jsonResponse(
          {
            code: 'POSSIBLE_DUPLICATE',
            matches: [{ id: 'p1', uhid: 'NREG0001', name: 'Mock Alpha' }],
          },
          409,
        ),
    });
    fillRequired();
    fireEvent.click(screen.getByRole('button', { name: form.submitRegister }));
    await screen.findByText(staffCopy.patients.duplicate.title);
    fireEvent.click(screen.getByRole('button', { name: staffCopy.patients.duplicate.cancel }));
    expect(screen.queryByText(staffCopy.patients.duplicate.title)).toBeNull();
  });

  it('guards double submit while a request is in flight', async () => {
    let resolvePost: ((value: ReturnType<typeof jsonResponse>) => void) | undefined;
    await renderRegister({
      'POST /api/staff/patients': () =>
        new Promise((resolve) => {
          resolvePost = resolve;
        }) as unknown as ReturnType<typeof jsonResponse>,
    });
    fillRequired();
    const button = screen.getByRole('button', { name: form.submitRegister });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(postCalls().length).toBe(1));
    resolvePost?.(jsonResponse({ id: 'new4', uhid: 'NREG0012' }));
    await waitFor(() => expect(pushMock).toHaveBeenCalled());
  });

  it('on failed silent refresh keeps values and shows sign-in link', async () => {
    await renderRegister({
      'POST /api/staff/patients': () => jsonResponse({ code: 'SESSION_EXPIRED' }, 401),
      'POST /api/auth/refresh-session': () => jsonResponse({ ok: false }, 401),
    });
    fillRequired();
    type(form.name, 'Keep Me');
    fireEvent.click(screen.getByRole('button', { name: form.submitRegister }));
    expect(await screen.findByText(form.sessionExpiredTitle)).toBeTruthy();
    expect(screen.getByRole('link', { name: form.signInAgain }).getAttribute('target')).toBe(
      '_blank',
    );
    expect(field(form.name).value).toBe('Keep Me');
  });

  it('maps other submit failures to copy in an alert', async () => {
    await renderRegister({
      'POST /api/staff/patients': () => jsonResponse({ code: 'FORBIDDEN' }, 403),
    });
    fillRequired();
    fireEvent.click(screen.getByRole('button', { name: form.submitRegister }));
    expect(await screen.findByText(staffCopy.errors.forbidden)).toBeTruthy();
  });

  it('shows a load error when form-config cannot be fetched', async () => {
    mockRoutes({
      'GET /api/staff/patients/form-config': () => jsonResponse({ code: 'FORBIDDEN' }, 403),
    });
    render(<PatientForm mode="register" title="Register patient" backHref="/app/patients" />);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(staffCopy.errors.forbidden);
  });

  it('keeps Register in the page header form submit, after Cancel', async () => {
    await renderRegister();
    const register = screen.getByRole('button', { name: form.submitRegister });
    expect(register.getAttribute('form')).toBe('patient-form');
    expect(document.getElementById('patient-form')).toBeTruthy();
    const cancel = screen.getByRole('link', { name: form.cancel });
    expect(
      cancel.compareDocumentPosition(register) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByText(form.registerLead)).toBeTruthy();
  });

  it('shows select placeholders for gender and custom dropdowns', async () => {
    await renderRegister();
    expect(screen.getByRole('option', { name: form.genderPlaceholder })).toBeTruthy();
    expect(screen.getByRole('option', { name: form.selectPlaceholder })).toBeTruthy();
  });

  it('applies config grid spans on form cells', async () => {
    await renderRegister();
    const nameCell = field(form.name).closest('.patient-form-cell');
    expect(nameCell?.getAttribute('data-span')).toBe('4');
    const genderCell = field(form.gender).closest('.patient-form-cell');
    expect(genderCell?.getAttribute('data-span')).toBe('3');
  });
});

describe('PatientForm (edit)', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    pushMock.mockReset();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  async function renderEdit(routes: Record<string, Handler> = {}) {
    mockRoutes({
      'GET /api/staff/patients/form-config': () => jsonResponse(config),
      'GET /api/staff/patients/p1': () => jsonResponse(detail),
      ...routes,
    });
    render(
      <PatientForm mode="edit" patientId="p1" title="Edit patient" backHref="/app/patients/p1" />,
    );
    await screen.findByLabelText(form.uhidReadOnly);
  }

  it('prefills national phone digits, UHID read-only, patches only changed fields', async () => {
    await renderEdit({ 'PATCH /api/staff/patients/p1': () => jsonResponse({ id: 'p1' }) });
    const uhid = screen.getByLabelText(form.uhidReadOnly) as HTMLInputElement;
    expect(uhid.value).toBe('NREG0001');
    expect(uhid.readOnly).toBe(true);
    expect(field(form.name).value).toBe('Mock Alpha');
    expect(field(form.phone).value).toBe('9876543210');
    expect(dobBox().value).toBe('15-01-1990');
    // an edit shows the age of the date of birth too
    expect(ageBox().value).toBe('36 y 10 m 25 d');
    expect(ageBox().readOnly).toBe(true);
    expect(screen.queryByTestId('next-uhid')).toBeNull();

    type(form.name, 'Mock Alpha Updated');
    fireEvent.click(screen.getByRole('button', { name: form.submitSave }));

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/app/patients/p1'));
    const patch = fetchMock.mock.calls.find(
      (call) => (call[1] as RequestInit | undefined)?.method === 'PATCH',
    ) as unknown[];
    expect(bodyOf(patch)).toEqual({ name: 'Mock Alpha Updated' });
  });

  it('skips the request when nothing changed', async () => {
    await renderEdit();
    fireEvent.click(screen.getByRole('button', { name: form.submitSave }));
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/app/patients/p1'));
    expect(
      fetchMock.mock.calls.some((call) => (call[1] as RequestInit | undefined)?.method === 'PATCH'),
    ).toBe(false);
  });

  it('shows the not-found state for an unknown patient', async () => {
    mockRoutes({
      'GET /api/staff/patients/form-config': () => jsonResponse(config),
      'GET /api/staff/patients/p1': () => jsonResponse({ code: 'UNKNOWN' }, 404),
    });
    render(
      <PatientForm mode="edit" patientId="p1" title="Edit patient" backHref="/app/patients/p1" />,
    );
    expect(await screen.findByText(staffCopy.patients.record.notFoundTitle)).toBeTruthy();
  });
});

describe('buildPatientBody', () => {
  const customFields = config.fields.filter((f) => f.code);

  it('never sends age and date of birth together', () => {
    const values = {
      ...emptyValues(),
      name: 'A',
      dobMode: 'age' as const,
      ageYears: '30',
      dateOfBirth: '1990-01-01',
    };
    const body = buildPatientBody(values, customFields);
    expect(body.ageYears).toBe(30);
    expect(body.dateOfBirth).toBeUndefined();
  });

  it('keeps estimated-age patients in age mode and omits unchanged values on edit', () => {
    const initial = valuesFromDetail({ ...detail, dobIsEstimated: true, ageYears: 40 });
    expect(initial.dobMode).toBe('age');
    expect(initial.ageYears).toBe('40');
    expect(buildPatientBody(initial, customFields, initial)).toEqual({});
  });
});

describe('PatientForm server boot data and visual rules', () => {
  it('renders from boot data without any client fetch (register)', () => {
    const fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
    render(
      <PatientForm
        mode="register"
        title="Register patient"
        backHref="/app/patients"
        boot={{ fields: config.fields, nextUhid: '2627/00418' }}
      />,
    );
    expect(screen.getByLabelText(/^Full name/)).toBeTruthy();
    expect(screen.getByTestId('next-uhid-value').textContent).toBe('2627/00418');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('prefills edit from boot data and shows not-found / error failures', () => {
    const fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
    const { unmount } = render(
      <PatientForm
        mode="edit"
        patientId="p1"
        title="Edit patient"
        backHref="/app/patients/p1"
        boot={{ fields: config.fields, detail }}
      />,
    );
    expect((screen.getByLabelText(/^Full name/) as HTMLInputElement).value).toBe('Mock Alpha');
    unmount();
    const missing = render(
      <PatientForm
        mode="edit"
        patientId="p1"
        title="Edit patient"
        backHref="/app/patients/p1"
        boot={{ failure: 'notFound' }}
      />,
    );
    expect(screen.getByText(staffCopy.patients.record.notFoundTitle)).toBeTruthy();
    missing.unmount();
    render(
      <PatientForm
        mode="register"
        title="Register patient"
        backHref="/app/patients"
        boot={{ failure: { code: 'FORBIDDEN' } }}
      />,
    );
    expect(screen.getByRole('alert').textContent).toBe(staffCopy.errors.forbidden);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
