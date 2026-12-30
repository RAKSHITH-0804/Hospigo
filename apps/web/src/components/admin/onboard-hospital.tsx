'use client';

import { ArrowLeft, Check } from 'lucide-react';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { BILLING_MODULE } from '@/config/billing';
import { FormGrid } from '@/components/ui/form-blocks';
import { PageHeader } from '@/components/ui/page-header';
import { Button, buttonVariants } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Panel } from '@/components/ui/panel';
import { Workspace } from '@/components/ui/workspace';
import { OnboardDone } from '@/components/admin/onboard-done';
import { InputField } from '@/components/ui/field';
import { Stepper } from '@/components/ui/stepper';
import { staffCopy } from '@/config/staff-copy';
import { fill } from '@/lib/opd/clinical-format';
import { cn } from '@/lib/utils';
import { onboardHospital } from '@/lib/indigo/client';
import { indigoErrorMessage } from '@/lib/indigo/errors';
import type { OnboardResult } from '@/lib/indigo/types';

const copy = staffCopy.admin.console;
const hqCopy = staffCopy.admin.hq;

type BranchDraft = { code: string; name: string; accessCode: string };

/** The form that creates a hospital (Indigo Owner only; the API refuses anyone else). */
export function OnboardHospital({
  moduleCatalog,
}: {
  moduleCatalog: Array<{ code: string; name: string }>;
}) {
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [branches, setBranches] = useState<BranchDraft[]>([
    { code: 'MAIN', name: 'Main Branch', accessCode: '' },
  ]);
  const [mainIndex, setMainIndex] = useState(0);
  // ticked to start with: Outpatient, and Billing where the catalog has it
  const startModules = () =>
    moduleCatalog.some((m) => m.code === BILLING_MODULE) ? ['OPD', BILLING_MODULE] : ['OPD'];
  const [modules, setModules] = useState<string[]>(startModules);
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<OnboardResult | null>(null);

  const setBranch = (index: number, patch: Partial<BranchDraft>) =>
    setBranches((current) => current.map((b, i) => (i === index ? { ...b, ...patch } : b)));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) {
      return;
    }
    if (step < 3) {
      setStep((step + 1) as 2 | 3);
      return;
    }
    setBusy(true);
    setError(null);
    const result = await onboardHospital({
      code: code.trim(),
      name: name.trim(),
      branches: branches.map((b, index) => ({ ...b, isMain: index === mainIndex })),
      moduleCodes: modules,
      superAdmin: { name: adminName.trim(), email: adminEmail.trim() },
    });
    setBusy(false);
    if (!result.ok) {
      setError(indigoErrorMessage(result));
      return;
    }
    setDone(result.data);
  }

  function reset() {
    setCode('');
    setName('');
    setBranches([{ code: 'MAIN', name: 'Main Branch', accessCode: '' }]);
    setMainIndex(0);
    setModules(startModules());
    setAdminName('');
    setAdminEmail('');
    setStep(1);
    setError(null);
    setDone(null);
  }

  if (done) {
    return <OnboardDone result={done} moduleCount={modules.length} onAnother={reset} />;
  }

  const checklist = [
    hqCopy.step1,
    copy.branchesHeading,
    staffCopy.hqUi.done.adminHeading,
    copy.modulesHeading,
  ];

  return (
    <form
      className="section-stack content-container-inner hq-onboard"
      onSubmit={(event) => void submit(event)}
      noValidate
    >
      <PageHeader
        title={copy.onboardTitle}
        description={copy.onboardHint}
        actions={
          busy ? null : (
            <Link
              href="/admin"
              className={cn(buttonVariants({ variant: 'outline' }), 'touch-target')}
            >
              <ArrowLeft aria-hidden="true" className="size-4" />
              {hqCopy.back}
            </Link>
          )
        }
      />
      <div className="ui-panel hq-onboard-tabs">
        <Stepper steps={[hqCopy.step1, hqCopy.step2, hqCopy.step3]} current={step - 1} />
      </div>
      <Workspace layout="details">
        <section className="hq-form-card">
          <header className="hq-form-head">
            <h2 className="type-section-title">
              {fill(hqCopy.stepOf, { n: step })} ·{' '}
              {[hqCopy.step1, hqCopy.step2, hqCopy.step3][step - 1]}
            </h2>
          </header>
          <div className="hq-form-body">
            {step === 1 ? (
              <>
                <FormGrid>
                  <InputField
                    label={copy.hospitalCode}
                    value={code}
                    disabled={busy}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                  />
                  <InputField
                    label={copy.hospitalName}
                    value={name}
                    disabled={busy}
                    onChange={(e) => setName(e.target.value)}
                  />
                </FormGrid>
                <div className="flex flex-col gap-[var(--space-3)]">
                  {branches.map((branch, index) => (
                    <fieldset key={index} className="hq-branch-row" disabled={busy}>
                      <InputField
                        label={copy.branchCode}
                        value={branch.code}
                        onChange={(e) => setBranch(index, { code: e.target.value.toUpperCase() })}
                      />
                      <InputField
                        label={copy.branchName}
                        value={branch.name}
                        onChange={(e) => setBranch(index, { name: e.target.value })}
                      />
                      <div className="flex flex-col gap-[var(--space-1)]">
                        <label className="flex items-center gap-[var(--space-1)] type-label">
                          <input
                            type="radio"
                            name="main-branch"
                            checked={mainIndex === index}
                            onChange={() => setMainIndex(index)}
                          />
                          {copy.branchMain}
                        </label>
                        {branches.length > 1 ? (
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => {
                              setBranches((current) => current.filter((_, i) => i !== index));
                              setMainIndex(0);
                            }}
                          >
                            {copy.removeBranch}
                          </Button>
                        ) : null}
                      </div>
                    </fieldset>
                  ))}
                  <div>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        setBranches((current) => [
                          ...current,
                          { code: '', name: '', accessCode: '' },
                        ])
                      }
                    >
                      {copy.addBranch}
                    </Button>
                  </div>
                </div>
              </>
            ) : null}
            {step === 2 ? (
              <FormGrid>
                {branches.map((branch, index) => (
                  <InputField
                    key={index}
                    label={`${copy.branchAccessCode}: ${branch.name || branch.code}`}
                    value={branch.accessCode}
                    disabled={busy}
                    onChange={(e) => setBranch(index, { accessCode: e.target.value })}
                  />
                ))}
                <InputField
                  label={copy.adminName}
                  value={adminName}
                  disabled={busy}
                  onChange={(e) => setAdminName(e.target.value)}
                />
                <InputField
                  label={copy.adminEmail}
                  type="email"
                  value={adminEmail}
                  disabled={busy}
                  onChange={(e) => setAdminEmail(e.target.value)}
                />
              </FormGrid>
            ) : null}
            {step === 3 ? (
              <div className="flex flex-col gap-[var(--space-1)]">
                <p className="type-label font-medium">{copy.modulesHeading}</p>
                <div className="hq-module-list">
                  {moduleCatalog.map((module) => (
                    <Checkbox
                      key={module.code}
                      label={module.name}
                      checked={modules.includes(module.code)}
                      disabled={busy}
                      onChange={(event) =>
                        setModules((current) =>
                          event.target.checked
                            ? [...current, module.code]
                            : current.filter((c) => c !== module.code),
                        )
                      }
                    />
                  ))}
                </div>
              </div>
            ) : null}
            {error ? (
              <p role="alert" className="type-label text-destructive">
                {error}
              </p>
            ) : null}
          </div>
          <footer className="hq-form-foot">
            {step === 1 ? (
              <Link
                href="/admin"
                className={cn(buttonVariants({ variant: 'outline' }), 'touch-target')}
              >
                {copy.branchCancel}
              </Link>
            ) : null}
            {step > 1 ? (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setStep((step - 1) as 1 | 2)}
              >
                {hqCopy.previous}
              </Button>
            ) : null}
            <Button type="submit" className="touch-target" disabled={busy}>
              {step < 3 ? hqCopy.next : busy ? copy.creating : copy.create}
            </Button>
          </footer>
        </section>
        <Panel title={staffCopy.kit.stepsLabel}>
          <ul className="hq-checklist">
            {checklist.map((item) => (
              <li key={item}>
                <Check aria-hidden="true" />
                {item}
              </li>
            ))}
          </ul>
        </Panel>
      </Workspace>
    </form>
  );
}
