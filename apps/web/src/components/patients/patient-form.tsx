'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Hospital, Search, TriangleAlert, User, Users } from 'lucide-react';
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { LoadingState } from '@/components/states/loading-state';
import { EmptyState } from '@/components/states/empty-state';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { InputField, SelectField } from '@/components/ui/field';
import { FormActions } from '@/components/ui/form-blocks';
import { PageHeader } from '@/components/ui/page-header';
import { Workspace } from '@/components/ui/workspace';
import { PatientLookup } from '@/components/patients/patient-lookup';
import { citiesOfState, INDIA_STATE_NAMES } from '@/data/india-states-cities';
import { hospitalTodayIso } from '@/lib/dates/calendar';
import {
  PATIENT_FORM_ADDRESS_ORDER,
  PATIENT_FORM_ELEMENT_ID,
  PATIENT_FORM_EXTRA_CELL_SPAN,
  PATIENT_FORM_PATIENT_ORDER,
  PATIENT_FORM_SECTION_ORDER,
  patientFormFieldId,
  patientFormFieldSpan,
  PATIENT_AGE_DAYS_MAX,
  PATIENT_AGE_MONTHS_MAX,
  patientsWebConfig,
} from '@/config/patients';
import { sessionConfig } from '@/config/session';
import { staffCopy } from '@/config/staff-copy';
import {
  buildListPath,
  PATIENTS_API,
  PATIENTS_FORM_CONFIG_API,
  UHID_NEXT_API,
  errorMessageFor,
  fieldErrorMessageFor,
  patientPath,
  patientsApi,
} from '@/lib/patients/client';
import {
  buildPatientBody,
  emptyValues,
  isEmptyBody,
  isSupportedCustomType,
  valuesFromDetail,
  type FormValues,
  type TextKey,
} from '@/lib/patients/payload';
import type {
  DuplicateMatch,
  FormConfigField,
  FormConfigResponse,
  NextUhidResponse,
  PatientDetail,
  PatientListItem,
  PatientSearchResponse,
} from '@/lib/patients/types';
import {
  ageFromDob,
  formatAgeParts,
  formatDobInput,
  isoToDisplayDate,
  parseDobText,
} from '@/lib/patients/age';
import { newVisitPath } from '@/lib/opd/client';
import { ageDisplay, digitsOnly, genderLabel } from '@/lib/patients/format';
import { cn } from '@/lib/utils';

const copy = staffCopy.patients;
const formCopy = copy.form;

type Phase = 'loading' | 'ready' | 'error' | 'notFound';

/** First-paint data fetched on the server by the page (no client fetch on load). */
export type PatientFormBoot = {
  fields?: FormConfigField[];
  detail?: PatientDetail;
  /** Server fetch failed: show not-found or the error code message. */
  failure?: 'notFound' | { code: string };
  /** The formatted UHID the next new patient will get (register only; absent when it could not be read). */
  nextUhid?: string | null;
};

type Props = ({ mode: 'register'; patientId?: undefined } | { mode: 'edit'; patientId: string }) & {
  title: string;
  backHref: string;
  boot?: PatientFormBoot;
  /** The latest patients, for the lookup beside the registration form (absent: no lookup). */
  recent?: readonly PatientListItem[];
};

function bootState(boot: PatientFormBoot | undefined) {
  if (!boot) {
    return null;
  }
  if (boot.failure === 'notFound') {
    return { phase: 'notFound' as Phase };
  }
  if (boot.failure) {
    return { phase: 'error' as Phase, loadError: errorMessageFor(boot.failure.code) };
  }
  const fields = boot.fields ?? [];
  const values = boot.detail ? valuesFromDetail(boot.detail) : undefined;
  return {
    phase: 'ready' as Phase,
    fields,
    uhid: boot.detail?.uhid ?? '',
    values,
    registeredOn: boot.detail?.createdAt ?? '',
    nextUhid: boot.nextUhid ?? '',
  };
}

function wrapCell(field: FormConfigField, node: ReactNode, span?: number, key?: string): ReactNode {
  if (!node) {
    return null;
  }
  const cells = span ?? patientFormFieldSpan(field);
  return (
    <div
      key={key ?? field.key ?? field.code ?? String(cells)}
      className="patient-form-cell"
      data-span={String(cells)}
      data-field={key ?? patientFormFieldId(field)}
    >
      {node}
    </div>
  );
}

function recordHref(id: string): string {
  return `/app/patients/${encodeURIComponent(id)}`;
}

function catalogToValueKey(catalogKey: string): TextKey | 'dateOfBirth' | 'ageYears' | null {
  switch (catalogKey) {
    case 'name':
      return 'name';
    case 'gender':
      return 'gender';
    case 'date_of_birth':
      return 'dateOfBirth';
    case 'phone':
      return 'phone';
    case 'email':
      return 'email';
    case 'address_street':
      return 'addressStreet';
    case 'address_cross':
      return 'addressCross';
    case 'address_area':
      return 'addressArea';
    case 'address_city':
      return 'addressCity';
    case 'address_state':
      return 'addressState';
    case 'address_pincode':
      return 'addressPincode';
    default:
      return null;
  }
}

/** The three blocks of the form, in the order of the design (each takes the fields of its sections). */
const FORM_BLOCKS = [
  { id: 'PATIENT', sections: ['PERSONAL', 'CONTACT'] },
  { id: 'ADDRESS', sections: ['ADDRESS'] },
  { id: 'KIN', sections: ['RELATIVE', 'OTHER'] },
] as const;

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function PatientForm(props: Props) {
  const { mode, patientId, title, backHref, boot, recent } = props;
  const router = useRouter();
  const [seed] = useState(() => bootState(boot));
  const [phase, setPhase] = useState<Phase>(seed?.phase ?? 'loading');
  const [loadError, setLoadError] = useState<string | null>(
    seed && 'loadError' in seed ? (seed.loadError ?? null) : null,
  );
  const [fields, setFields] = useState<FormConfigField[]>(
    seed && 'fields' in seed ? (seed.fields ?? []) : [],
  );
  const [uhid, setUhid] = useState(seed && 'uhid' in seed ? seed.uhid : '');
  const [initial, setInitial] = useState<FormValues | undefined>(
    seed && 'values' in seed ? seed.values : undefined,
  );
  const [values, setValues] = useState<FormValues>(
    seed && 'values' in seed && seed.values ? seed.values : emptyValues,
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [sessionPrompt, setSessionPrompt] = useState(false);
  const [duplicates, setDuplicates] = useState<DuplicateMatch[] | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // The date of birth as typed (dd-mm-yyyy); the iso date and the age live in `values`.
  const [dobText, setDobText] = useState(() =>
    seed && 'values' in seed && seed.values ? isoToDisplayDate(seed.values.dateOfBirth) : '',
  );
  const [registeredOn, setRegisteredOn] = useState(
    seed && 'registeredOn' in seed ? seed.registeredOn : '',
  );
  // The UHID the next new patient will get: a preview, the server gives the real number at Register.
  const [nextUhid, setNextUhid] = useState(seed && 'nextUhid' in seed ? seed.nextUhid : '');
  const [summaryCount, setSummaryCount] = useState(0);
  // people of this hospital who already have the phone number typed (register only)
  const [phoneMatches, setPhoneMatches] = useState<PatientSearchResponse['items']>([]);
  const fieldRefs = useRef<Record<string, HTMLElement | null>>({});

  const cfg = patientsWebConfig;

  const load = useCallback(async () => {
    setPhase('loading');
    setLoadError(null);
    const [config, detail] = await Promise.all([
      patientsApi<FormConfigResponse>(PATIENTS_FORM_CONFIG_API),
      mode === 'edit' && patientId
        ? patientsApi<PatientDetail>(patientPath(patientId))
        : Promise.resolve(null),
    ]);
    if (!config.ok) {
      setLoadError(errorMessageFor(config.code));
      setPhase('error');
      return;
    }
    if (detail && !detail.ok) {
      if (detail.status === 404) {
        setPhase('notFound');
      } else {
        setLoadError(errorMessageFor(detail.code));
        setPhase('error');
      }
      return;
    }
    setFields([...(config.data?.fields ?? [])]);
    if (detail?.ok) {
      const next = valuesFromDetail(detail.data);
      setUhid(detail.data.uhid);
      setInitial(next);
      setValues(next);
      setDobText(isoToDisplayDate(next.dateOfBirth));
      setRegisteredOn(detail.data.createdAt ?? '');
    }
    setPhase('ready');
  }, [mode, patientId]);

  useEffect(() => {
    // Pages pass `boot` (fetched on the server). Without it the form loads on its own.
    if (!seed) {
      void load();
    }
  }, [load, seed]);

  // Phone first: as soon as the whole number is typed, look for patients that already have it.
  useEffect(() => {
    if (mode !== 'register' || values.phone.length !== patientsWebConfig.phoneNationalLength) {
      setPhoneMatches([]);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void patientsApi<PatientSearchResponse>(
        buildListPath({ sort: '', page: 1, pageSize: 5, q: values.phone }),
        { signal: controller.signal },
      ).then((res) => {
        if (controller.signal.aborted) {
          return;
        }
        setPhoneMatches(
          res.ok ? res.data.items.filter((p) => (p.phone ?? '').endsWith(values.phone)) : [],
        );
      });
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [mode, values.phone]);

  const fieldsBySection = useMemo(() => {
    const map = new Map<string, FormConfigField[]>();
    for (const section of PATIENT_FORM_SECTION_ORDER) {
      map.set(section, []);
    }
    for (const field of fields) {
      const section = field.section && map.has(field.section) ? field.section : 'OTHER';
      map.get(section)!.push(field);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.sortOrder - b.sortOrder);
    }
    return map;
  }, [fields]);

  function setText(key: TextKey, value: string) {
    setValues((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: '' }));
  }

  function setCustom(code: string, value: string) {
    setValues((prev) => ({ ...prev, custom: { ...prev.custom, [code]: value } }));
    setErrors((prev) => ({ ...prev, [`custom:${code}`]: '' }));
  }

  const today = hospitalTodayIso();
  const dobParsed = parseDobText(dobText, today, cfg.ageMax);
  const dobAge = dobParsed.status === 'ok' ? ageFromDob(dobParsed.iso, today) : null;

  /** The typed digits become dd-mm-yyyy; a valid date fills the age, an empty text gives the age field back. */
  function onDobChange(raw: string) {
    const text = formatDobInput(raw);
    setDobText(text);
    const parsed = parseDobText(text, today, cfg.ageMax);
    setValues((prev) => ({
      ...prev,
      dobMode: text === '' ? 'age' : 'dob',
      dateOfBirth: parsed.status === 'ok' ? parsed.iso : '',
      // the age of a date of birth is never typed: the typed years (and the months and days of an old estimate)
      // are dropped as soon as the date of birth is used
      ageYears: text === '' ? prev.ageYears : '',
      ageMonths: text === '' ? prev.ageMonths : '',
      ageDays: text === '' ? prev.ageDays : '',
    }));
    setErrors((prev) => ({ ...prev, dateOfBirth: '', ageYears: '' }));
  }

  function onAgeChange(raw: string) {
    const next = digitsOnly(raw, cfg.ageMaxDigits);
    setValues((prev) => ({ ...prev, dobMode: 'age', ageYears: next, dateOfBirth: '' }));
    setErrors((prev) => ({ ...prev, ageYears: '', dateOfBirth: '' }));
  }

  /** The next UHID is only a preview: read it again when the page shows and after every registration. */
  const refreshNextUhid = useCallback(async () => {
    if (mode !== 'register') {
      return;
    }
    const result = await patientsApi<NextUhidResponse>(UHID_NEXT_API);
    setNextUhid(result.ok ? result.data.nextUhidPreview : '');
  }, [mode]);

  // The next UHID box: read on load when the page did not bring it, and again whenever the tab comes back.
  useEffect(() => {
    if (mode !== 'register' || phase !== 'ready') {
      return;
    }
    if (!nextUhid) {
      void refreshNextUhid();
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void refreshNextUhid();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [mode, phase, refreshNextUhid]);

  function setRef(key: string, el: HTMLElement | null) {
    fieldRefs.current[key] = el;
  }

  function validate(): Record<string, string> {
    const next: Record<string, string> = {};
    for (const field of fields) {
      if (field.key === 'name') {
        if (!values.name.trim()) {
          next.name = formCopy.fieldErrorRequired;
        }
        continue;
      }
      if (field.key === 'date_of_birth') {
        if (dobParsed.status === 'empty') {
          const years = values.ageYears.trim();
          if (!years) {
            if (field.required) {
              next.ageYears = formCopy.fieldErrorAgeOrDobRequired;
            }
          } else {
            const age = Number(years);
            if (!Number.isInteger(age) || age < cfg.ageMin || age > cfg.ageMax) {
              next.ageYears = formCopy.fieldErrorInvalid;
            }
            const months = values.ageMonths.trim();
            const days = values.ageDays.trim();
            if (months && !(Number(months) >= 0 && Number(months) <= PATIENT_AGE_MONTHS_MAX)) {
              next.ageYears = formCopy.fieldErrorInvalid;
            }
            if (days && !(Number(days) >= 0 && Number(days) <= PATIENT_AGE_DAYS_MAX)) {
              next.ageYears = formCopy.fieldErrorInvalid;
            }
          }
        } else if (dobParsed.status === 'future') {
          next.dateOfBirth = formCopy.fieldErrorDobFuture;
        } else if (dobParsed.status !== 'ok') {
          next.dateOfBirth = formCopy.fieldErrorDobInvalid;
        }
        continue;
      }
      if (field.key === 'phone') {
        const phone = values.phone.trim();
        if (!phone) {
          if (field.required) {
            next.phone = formCopy.fieldErrorRequired;
          }
        } else if (phone.length !== cfg.phoneNationalLength) {
          next.phone = formCopy.fieldErrorInvalid;
        }
        continue;
      }
      if (field.key === 'email') {
        const email = values.email.trim();
        if (!email) {
          if (field.required) {
            next.email = formCopy.fieldErrorRequired;
          }
        } else if (!isValidEmail(email)) {
          next.email = formCopy.fieldErrorInvalid;
        }
        continue;
      }
      if (field.key === 'address_pincode') {
        const pin = values.addressPincode.trim();
        if (!pin) {
          if (field.required) {
            next.addressPincode = formCopy.fieldErrorRequired;
          }
        } else if (pin.length !== cfg.pincodeLength) {
          next.addressPincode = formCopy.fieldErrorInvalid;
        }
        continue;
      }
      if (field.key) {
        const valueKey = catalogToValueKey(field.key);
        if (valueKey && valueKey !== 'dateOfBirth' && valueKey !== 'ageYears') {
          if (field.required && !values[valueKey].trim()) {
            next[valueKey] = formCopy.fieldErrorRequired;
          }
        }
        continue;
      }
      if (field.code) {
        if (!isSupportedCustomType(field.dataType)) {
          continue;
        }
        const raw = (values.custom[field.code] ?? '').trim();
        if (!raw) {
          if (field.required) {
            next[`custom:${field.code}`] = formCopy.fieldErrorRequired;
          }
        } else if (field.dataType === 'NUMBER' && !Number.isFinite(Number(raw))) {
          next[`custom:${field.code}`] = formCopy.fieldErrorInvalid;
        }
      }
    }
    return next;
  }

  function focusFirstError(found: Record<string, string>) {
    const order: string[] = [];
    for (const section of PATIENT_FORM_SECTION_ORDER) {
      for (const field of fieldsBySection.get(section) ?? []) {
        if (field.key === 'date_of_birth') {
          order.push('dateOfBirth', 'ageYears');
        } else if (field.key) {
          const vk = catalogToValueKey(field.key);
          if (vk) {
            order.push(vk);
          }
        } else if (field.code) {
          order.push(`custom:${field.code}`);
        }
      }
    }
    for (const key of order) {
      if (found[key]) {
        const el = fieldRefs.current[key];
        if (typeof el?.scrollIntoView === 'function') {
          el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
        el?.focus();
        break;
      }
    }
  }

  function mapApiFieldErrors(apiErrors: Record<string, string>): Record<string, string> {
    const next: Record<string, string> = {};
    const unmapped: string[] = [];
    for (const [key, code] of Object.entries(apiErrors)) {
      const message = fieldErrorMessageFor(code);
      if (key === 'ageYears') {
        // the age is the date of birth's when one is typed: say it once, on the box that holds the problem
        if (dobText) {
          next.dateOfBirth = message;
        } else {
          next.ageYears = message;
        }
        continue;
      }
      if (key === 'date_of_birth') {
        if (dobText) {
          next.dateOfBirth = message;
        } else {
          next.ageYears = message;
        }
        continue;
      }
      if (key.startsWith('custom.')) {
        next[`custom:${key.slice('custom.'.length)}`] = message;
        continue;
      }
      const valueKey = catalogToValueKey(key);
      if (valueKey && valueKey !== 'dateOfBirth' && valueKey !== 'ageYears') {
        next[valueKey] = message;
        continue;
      }
      unmapped.push(key);
    }
    if (unmapped.length) {
      setFormError(formCopy.fieldErrorInvalid);
    }
    return next;
  }

  async function submit(confirmDuplicate: boolean) {
    if (submitting) {
      return;
    }
    const found = validate();
    setErrors(found);
    setFormError(null);
    setSessionPrompt(false);
    const count = Object.values(found).filter(Boolean).length;
    setSummaryCount(count);
    if (count > 0) {
      focusFirstInvalid(() => focusFirstError(found));
      return;
    }
    setSummaryCount(0);
    const visibleCustom = fields.filter((f) => f.code && isSupportedCustomType(f.dataType));
    const body = buildPatientBody(values, visibleCustom, mode === 'edit' ? initial : undefined);

    if (mode === 'edit' && patientId) {
      if (isEmptyBody(body)) {
        router.push(recordHref(patientId));
        return;
      }
      setSubmitting(true);
      const result = await patientsApi<{ id: string }>(patientPath(patientId), {
        method: 'PATCH',
        body,
      });
      setSubmitting(false);
      if (result.ok) {
        router.push(recordHref(result.data?.id ?? patientId));
        return;
      }
      if (result.status === 401) {
        setSessionPrompt(true);
        return;
      }
      if (result.status === 400 && result.fieldErrors) {
        const mapped = mapApiFieldErrors(result.fieldErrors);
        setErrors(mapped);
        setSummaryCount(Object.keys(mapped).length);
        focusFirstInvalid(() => focusFirstError(mapped));
        return;
      }
      setFormError(errorMessageFor(result.code));
      return;
    }

    setSubmitting(true);
    const result = await patientsApi<{ id: string; uhid: string }>(PATIENTS_API, {
      method: 'POST',
      body: confirmDuplicate ? { ...body, confirmDuplicate: true } : body,
    });
    setSubmitting(false);
    if (result.ok) {
      setDuplicates(null);
      // the number just given is gone: show the next one at once (the next page load reads it again)
      void refreshNextUhid();
      router.push(recordHref(result.data.id));
      return;
    }
    if (result.status === 401) {
      setSessionPrompt(true);
      return;
    }
    if (result.status === 409 && result.code === 'POSSIBLE_DUPLICATE' && result.matches?.length) {
      setDuplicates(result.matches);
      return;
    }
    setDuplicates(null);
    if (result.status === 400 && result.fieldErrors) {
      const mapped = mapApiFieldErrors(result.fieldErrors);
      setErrors(mapped);
      setSummaryCount(Object.keys(mapped).length);
      focusFirstInvalid(() => focusFirstError(mapped));
      return;
    }
    setFormError(errorMessageFor(result.code));
  }

  function focusFirstInvalid(fn: () => void) {
    window.setTimeout(fn, 0);
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit(false);
  }

  const cancelHref = mode === 'edit' && patientId ? recordHref(patientId) : '/app/patients';

  const headerActions =
    mode === 'register' ? (
      <Link href="/app/patients" className={cn(buttonVariants({ variant: 'outline' }))}>
        <Search aria-hidden="true" />
        {formCopy.searchExisting}
      </Link>
    ) : undefined;
  const headerDescription = mode === 'register' ? formCopy.registerLead : undefined;

  if (phase === 'loading') {
    return (
      <div className="flex flex-col gap-[var(--space-4)]">
        <PageHeader
          title={title}
          description={headerDescription}
          backHref={backHref}
          actions={headerActions}
        />
        <LoadingState label={copy.search.loading} />
      </div>
    );
  }
  if (phase === 'notFound') {
    return (
      <div className="flex flex-col gap-[var(--space-4)]">
        <PageHeader title={title} backHref={backHref} />
        <EmptyState
          title={copy.record.notFoundTitle}
          description={copy.record.notFoundDescription}
        />
      </div>
    );
  }
  if (phase === 'error') {
    return (
      <div className="flex flex-col gap-[var(--space-4)]">
        <PageHeader
          title={title}
          description={headerDescription}
          backHref={backHref}
          actions={headerActions}
        />
        <p role="alert" className="type-label text-destructive">
          {loadError ?? staffCopy.errors.tryAgain}
        </p>
      </div>
    );
  }

  const duplicateColumns: Array<DataTableColumn<DuplicateMatch>> = [
    {
      id: 'uhid',
      header: copy.duplicate.columnUhid,
      cell: (row) => <Link href={recordHref(row.id)}>{row.uhid}</Link>,
    },
    { id: 'name', header: copy.duplicate.columnName, cell: (row) => row.name },
  ];

  function renderBuiltin(field: FormConfigField): ReactNode {
    if (!field.key) {
      return null;
    }
    if (field.key === 'name') {
      return wrapCell(
        field,
        <InputField
          ref={(el) => setRef('name', el)}
          label={formCopy.name}
          required
          value={values.name}
          onChange={(e) => setText('name', e.target.value)}
          error={errors.name || undefined}
          autoComplete="off"
        />,
      );
    }
    if (field.key === 'gender') {
      return wrapCell(
        field,
        <SelectField
          ref={(el) => setRef('gender', el)}
          label={formCopy.gender}
          required={field.required}
          value={values.gender}
          onChange={(e) => setText('gender', e.target.value)}
          error={errors.gender || undefined}
        >
          <option value="">{formCopy.genderPlaceholder}</option>
          <option value={formCopy.genderMaleValue}>{formCopy.genderMale}</option>
          <option value={formCopy.genderFemaleValue}>{formCopy.genderFemale}</option>
          <option value={formCopy.genderOtherValue}>{formCopy.genderOther}</option>
        </SelectField>,
      );
    }
    if (field.key === 'date_of_birth') {
      // The date of birth and the age sit side by side. A valid date of birth works the age out (the age field
      // is then read-only); with no date of birth the age is typed in years.
      const ageReadOnly = dobText !== '';
      const ageShown = ageReadOnly
        ? dobAge
          ? formatAgeParts(dobAge, copy.ageUnits)
          : ''
        : values.ageYears;
      return (
        <>
          {wrapCell(
            field,
            <InputField
              ref={(el) => setRef('dateOfBirth', el)}
              label={formCopy.dateOfBirth}
              required={field.required}
              inputMode="numeric"
              placeholder={formCopy.dobPlaceholder}
              maxLength={10}
              value={dobText}
              onChange={(e) => onDobChange(e.target.value)}
              error={errors.dateOfBirth || undefined}
              autoComplete="off"
            />,
            undefined,
            'date_of_birth',
          )}
          {wrapCell(
            field,
            <InputField
              ref={(el) => setRef('ageYears', el)}
              label={formCopy.age}
              required={field.required}
              inputMode="numeric"
              placeholder={formCopy.agePlaceholder}
              maxLength={ageReadOnly ? undefined : cfg.ageMaxDigits}
              value={ageShown}
              readOnly={ageReadOnly}
              aria-readonly={ageReadOnly || undefined}
              data-testid="patient-age"
              onChange={(e) => onAgeChange(e.target.value)}
              error={errors.ageYears || undefined}
              hint={formCopy.ageHint}
              autoComplete="off"
            />,
            PATIENT_FORM_EXTRA_CELL_SPAN,
            'age',
          )}
        </>
      );
    }
    if (field.key === 'phone') {
      return wrapCell(
        field,
        <InputField
          ref={(el) => setRef('phone', el)}
          type="tel"
          inputMode="numeric"
          label={formCopy.phone}
          required={field.required}
          value={values.phone}
          maxLength={cfg.phoneNationalLength}
          startAdornment={
            <span aria-label={formCopy.phonePrefixAria}>{cfg.phoneCountryCodePrefix}</span>
          }
          onChange={(e) => setText('phone', digitsOnly(e.target.value, cfg.phoneNationalLength))}
          error={errors.phone || undefined}
          autoComplete="off"
        />,
      );
    }
    if (field.key === 'email') {
      return wrapCell(
        field,
        <InputField
          ref={(el) => setRef('email', el)}
          type="email"
          label={formCopy.email}
          required={field.required}
          value={values.email}
          onChange={(e) => setText('email', e.target.value)}
          error={errors.email || undefined}
          autoComplete="off"
        />,
      );
    }
    if (field.key === 'address_state') {
      const known = INDIA_STATE_NAMES.includes(values.addressState);
      return wrapCell(
        field,
        <SelectField
          ref={(el) => setRef('addressState', el)}
          label={formCopy.addressState}
          required={field.required}
          value={values.addressState}
          onChange={(e) => {
            setValues((prev) => ({ ...prev, addressState: e.target.value, addressCity: '' }));
            setErrors((prev) => ({ ...prev, addressState: '', addressCity: '' }));
          }}
          error={errors.addressState || undefined}
        >
          <option value="">{formCopy.statePlaceholder}</option>
          {values.addressState && !known ? (
            <option value={values.addressState}>{values.addressState}</option>
          ) : null}
          {INDIA_STATE_NAMES.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </SelectField>,
      );
    }
    if (field.key === 'address_city') {
      const cities = citiesOfState(values.addressState);
      const known = cities.includes(values.addressCity);
      return wrapCell(
        field,
        <SelectField
          ref={(el) => setRef('addressCity', el)}
          label={formCopy.addressCity}
          required={field.required}
          value={values.addressCity}
          disabled={!values.addressState}
          hint={values.addressState ? undefined : formCopy.cityNeedsState}
          onChange={(e) => setText('addressCity', e.target.value)}
          error={errors.addressCity || undefined}
        >
          <option value="">{formCopy.cityPlaceholder}</option>
          {values.addressCity && !known ? (
            <option value={values.addressCity}>{values.addressCity}</option>
          ) : null}
          {cities.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </SelectField>,
      );
    }
    const addressMap: Record<string, { key: TextKey; label: string }> = {
      address_street: { key: 'addressStreet', label: formCopy.addressStreet },
      address_cross: { key: 'addressCross', label: formCopy.addressCross },
      address_area: { key: 'addressArea', label: formCopy.addressArea },
      address_city: { key: 'addressCity', label: formCopy.addressCity },
      address_state: { key: 'addressState', label: formCopy.addressState },
      address_pincode: { key: 'addressPincode', label: formCopy.addressPincode },
    };
    const addr = addressMap[field.key];
    if (addr) {
      const isPin = field.key === 'address_pincode';
      return wrapCell(
        field,
        <InputField
          ref={(el) => setRef(addr.key, el)}
          label={addr.label}
          required={field.required}
          value={values[addr.key]}
          inputMode={isPin ? 'numeric' : undefined}
          maxLength={isPin ? cfg.pincodeLength : undefined}
          onChange={(e) =>
            setText(
              addr.key,
              isPin ? digitsOnly(e.target.value, cfg.pincodeLength) : e.target.value,
            )
          }
          error={errors[addr.key] || undefined}
          autoComplete="off"
        />,
      );
    }
    return null;
  }

  function renderCustom(field: FormConfigField): ReactNode {
    const code = field.code as string;
    const error = errors[`custom:${code}`] || undefined;
    if (!isSupportedCustomType(field.dataType)) {
      return wrapCell(
        field,
        <div className="flex flex-col gap-[var(--space-1)]">
          <p className="type-label-strong">{field.label}</p>
          <p className="type-small text-muted-foreground">{formCopy.unsupportedFieldType}</p>
        </div>,
      );
    }
    if (field.dataType === 'DROPDOWN') {
      const options = [...(field.options ?? [])].sort((a, b) => a.sortOrder - b.sortOrder);
      return wrapCell(
        field,
        <SelectField
          ref={(el) => setRef(`custom:${code}`, el)}
          label={field.label}
          required={field.required}
          value={values.custom[code] ?? ''}
          onChange={(e) => setCustom(code, e.target.value)}
          error={error}
        >
          <option value="">{formCopy.selectPlaceholder}</option>
          {options.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </SelectField>,
      );
    }
    const inputType =
      field.dataType === 'NUMBER' ? 'number' : field.dataType === 'DATE' ? 'date' : 'text';
    return wrapCell(
      field,
      <InputField
        ref={(el) => setRef(`custom:${code}`, el)}
        type={inputType}
        label={field.label}
        required={field.required}
        value={values.custom[code] ?? ''}
        onChange={(e) => setCustom(code, e.target.value)}
        error={error}
        autoComplete="off"
      />,
    );
  }

  /**
   * The fields of one block: the known ones in the order of the design, then the rest in the hospital's own order.
   * With `hideUnlistedBuiltins` a built-in field that is not in the list (the old Cross box) is not shown.
   */
  function blockFields(
    sections: readonly string[],
    order: readonly string[],
    hideUnlistedBuiltins: boolean,
  ): FormConfigField[] {
    const list = sections.flatMap((section) => fieldsBySection.get(section) ?? []);
    const rank = (f: FormConfigField) => order.indexOf(patientFormFieldId(f));
    const known = list.filter((f) => rank(f) >= 0).sort((a, b) => rank(a) - rank(b));
    const rest = list.filter((f) => rank(f) < 0 && !(hideUnlistedBuiltins && f.key));
    return [...known, ...rest];
  }

  const registrationDate = isoToDisplayDate(
    mode === 'edit' && registeredOn ? hospitalTodayIso(new Date(registeredOn)) : today,
  );

  function renderBlock(block: (typeof FORM_BLOCKS)[number]['id']): ReactNode {
    const list =
      block === 'PATIENT'
        ? blockFields(['PERSONAL', 'CONTACT'], PATIENT_FORM_PATIENT_ORDER, false)
        : block === 'ADDRESS'
          ? blockFields(['ADDRESS'], PATIENT_FORM_ADDRESS_ORDER, true)
          : blockFields(['RELATIVE', 'OTHER'], [], false);
    if (!list.length) {
      return null;
    }
    return (
      <div className="patient-form-grid">
        {list.map((field) => (
          <Fragment key={field.key ?? field.code}>
            {field.key ? renderBuiltin(field) : renderCustom(field)}
          </Fragment>
        ))}
        {block === 'PATIENT' ? (
          <div
            key="registration-date"
            className="patient-form-cell"
            data-span={String(PATIENT_FORM_EXTRA_CELL_SPAN)}
          >
            <InputField
              label={formCopy.registrationDate}
              value={registrationDate}
              readOnly
              aria-readonly="true"
            />
          </div>
        ) : null}
      </div>
    );
  }

  function blockTitle(block: (typeof FORM_BLOCKS)[number]['id']): string {
    return block === 'PATIENT'
      ? formCopy.sectionPatient
      : block === 'KIN'
        ? formCopy.sectionKinReference
        : formCopy.sectionAddress;
  }

  function blockIcon(block: (typeof FORM_BLOCKS)[number]['id']): ReactNode {
    const Icon = block === 'PATIENT' ? User : block === 'KIN' ? Users : Hospital;
    return <Icon aria-hidden="true" />;
  }

  return (
    <div className="flex flex-col gap-[var(--space-4)]">
      <PageHeader title={title} description={headerDescription} actions={headerActions} />
      <Workspace layout="main-side">
        <Card>
          <CardContent>
            <form
              id={PATIENT_FORM_ELEMENT_ID}
              onSubmit={onSubmit}
              noValidate
              className="patient-form flex flex-col gap-[var(--space-form-section-gap)]"
              aria-busy={submitting || undefined}
            >
              {summaryCount ? (
                <p role="alert" className="type-label-strong text-destructive">
                  {formCopy.validationSummary.replace('{count}', String(summaryCount))}
                </p>
              ) : null}
              {formError ? (
                <p role="alert" className="type-label-strong text-destructive">
                  {formError}
                </p>
              ) : null}
              {sessionPrompt ? (
                <div
                  role="alert"
                  className="type-label flex flex-col gap-[var(--space-2)] text-destructive"
                >
                  <p className="font-medium text-foreground">{formCopy.sessionExpiredTitle}</p>
                  <p>{formCopy.sessionExpiredBody}</p>
                  <a
                    href={sessionConfig.loginPath}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-primary underline"
                  >
                    {formCopy.signInAgain}
                  </a>
                </div>
              ) : null}

              {mode === 'edit' ? (
                <div className="patient-form-section">
                  <InputField label={formCopy.uhidReadOnly} value={uhid} readOnly />
                </div>
              ) : null}

              {FORM_BLOCKS.map((block) => {
                const content = renderBlock(block.id);
                if (!content) {
                  return null;
                }
                return (
                  <section
                    key={block.id}
                    aria-labelledby={`patient-section-${block.id}`}
                    className="patient-form-section"
                  >
                    <h2
                      id={`patient-section-${block.id}`}
                      className="patient-form-section-title ui-form-section-title"
                    >
                      {blockIcon(block.id)}
                      {blockTitle(block.id)}
                    </h2>
                    {block.id === 'PATIENT' && mode === 'register' && phoneMatches.length > 0 ? (
                      <div
                        className="patient-match-strip"
                        role="status"
                        aria-labelledby="patient-already-title"
                        data-testid="patient-already-panel"
                      >
                        <TriangleAlert aria-hidden="true" className="patient-match-icon" />
                        <div className="patient-match-body">
                          <p id="patient-already-title" className="type-label-strong">
                            {phoneMatches.length === 1
                              ? formCopy.alreadyOne
                              : formCopy.alreadyMany.replace('{n}', String(phoneMatches.length))}
                          </p>
                          <ul className="patient-already-list">
                            {phoneMatches.map((p) => (
                              <li key={p.id} className="patient-already-item">
                                <div className="patient-already-who">
                                  <span className="type-label-strong">{p.name}</span>
                                  <span className="type-small text-muted-foreground">
                                    {p.uhid} · {genderLabel(p.gender)} · {ageDisplay(p)}
                                  </span>
                                </div>
                                <div className="patient-already-actions">
                                  <Link
                                    href={recordHref(p.id)}
                                    aria-label={formCopy.alreadyOpenAria.replace('{name}', p.name)}
                                    className={cn(
                                      buttonVariants({ variant: 'outline', size: 'sm' }),
                                    )}
                                  >
                                    {formCopy.alreadyOpen}
                                  </Link>
                                  <Link
                                    href={newVisitPath(p.id)}
                                    aria-label={formCopy.alreadyVisitAria.replace('{name}', p.name)}
                                    className={cn(buttonVariants({ size: 'sm' }))}
                                  >
                                    {formCopy.alreadyVisit}
                                  </Link>
                                </div>
                              </li>
                            ))}
                          </ul>
                          <p className="type-small text-muted-foreground">
                            {formCopy.alreadySame} {formCopy.alreadyShared}
                          </p>
                        </div>
                      </div>
                    ) : null}
                    {content}
                  </section>
                );
              })}

              {duplicates ? (
                <section
                  aria-labelledby="patient-duplicate-title"
                  className="flex flex-col gap-[var(--space-2)] rounded-[var(--radius-control)] border border-border bg-accent p-[var(--space-3)]"
                >
                  <div>
                    <p id="patient-duplicate-title" className="type-label-strong">
                      {copy.duplicate.title}
                    </p>
                    <p className="type-label">{copy.duplicate.description}</p>
                  </div>
                  <DataTable
                    columns={duplicateColumns}
                    rows={duplicates}
                    ariaLabel={copy.duplicate.title}
                  />
                  <div className="flex flex-wrap justify-end gap-[var(--space-2)]">
                    <Button type="button" variant="outline" onClick={() => setDuplicates(null)}>
                      {copy.duplicate.cancel}
                    </Button>
                    <Button type="button" disabled={submitting} onClick={() => void submit(true)}>
                      {copy.duplicate.registerAnyway}
                    </Button>
                  </div>
                </section>
              ) : null}
              <FormActions
                footer
                info={
                  mode === 'register' && nextUhid ? (
                    <div className="next-uhid-box" data-testid="next-uhid">
                      <div>
                        <p className="next-uhid-label">{formCopy.nextUhidLabel}</p>
                        <p className="next-uhid-note">{formCopy.nextUhidNote}</p>
                      </div>
                      <b className="next-uhid-value" data-testid="next-uhid-value">
                        {nextUhid}
                      </b>
                    </div>
                  ) : undefined
                }
              >
                <Link href={cancelHref} className={cn(buttonVariants({ variant: 'outline' }))}>
                  {formCopy.cancel}
                </Link>
                <Button type="submit" form={PATIENT_FORM_ELEMENT_ID} disabled={submitting}>
                  {submitting
                    ? formCopy.submitting
                    : mode === 'edit'
                      ? formCopy.submitSave
                      : formCopy.submitRegister}
                </Button>
              </FormActions>
            </form>
          </CardContent>
        </Card>
        {mode === 'register' && recent ? <PatientLookup recent={recent} /> : null}
      </Workspace>
    </div>
  );
}
