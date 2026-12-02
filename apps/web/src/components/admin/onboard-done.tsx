'use client';

import { CircleCheck } from 'lucide-react';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { SecretField } from '@/components/ui/secret-field';
import { Stepper } from '@/components/ui/stepper';
import { staffCopy } from '@/config/staff-copy';
import { cn } from '@/lib/utils';
import type { OnboardResult } from '@/lib/indigo/types';
import { fill } from '@/lib/opd/clinical-format';

const copy = staffCopy.hqUi.done;
const hqCopy = staffCopy.admin.hq;

/**
 * The page after a hospital was created. The one-time password of the first Super Admin is only in
 * the props of this component (and so in memory): it is masked until Show, never written to storage,
 * the address or the console, and it is gone the moment this screen is left. The next steps are our
 * own words (the API's command line sentence is not shown).
 */
export function OnboardDone({
  result,
  moduleCount,
  onAnother,
}: {
  result: OnboardResult;
  moduleCount: number;
  onAnother: () => void;
}) {
  return (
    <div className="section-stack content-container-inner">
      <PageHeader
        title={staffCopy.admin.console.onboardTitle}
        description={staffCopy.admin.console.doneTitle}
        breadcrumbs={[
          { label: staffCopy.hqUi.home.hospitalsHeading, href: '/admin' },
          { label: staffCopy.admin.console.onboardTitle },
        ]}
      />
      <Stepper
        steps={[hqCopy.step1, hqCopy.step2, hqCopy.step3, staffCopy.kit.stepDone]}
        current={4}
      />
      <Card>
        <CardContent className="kit-done-hero">
          <span className="kit-state-icon" aria-hidden="true">
            <CircleCheck className="size-5" />
          </span>
          <h2 className="type-title font-semibold">
            {fill(copy.ready, { name: result.hospital.name })}
          </h2>
          <p className="type-label text-muted-foreground">
            {fill(copy.summary, { branches: result.branches.length, modules: moduleCount })}
          </p>
          <div className="flex flex-wrap justify-center gap-[var(--sp-2)]">
            <Link
              href={`/admin/hospitals/${encodeURIComponent(result.hospital.id)}`}
              className={cn(buttonVariants())}
            >
              {copy.openHospital}
            </Link>
            <Link href="/admin" className={cn(buttonVariants({ variant: 'outline' }))}>
              {copy.backToDashboard}
            </Link>
            <Button type="button" variant="outline" onClick={onAnother}>
              {copy.onboardAnother}
            </Button>
          </div>
        </CardContent>
      </Card>
      <div className="kit-card-grid">
        <Card>
          <CardHeader>
            <CardTitle>{copy.adminHeading}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-[var(--sp-3)]">
            <p className="type-small text-muted-foreground">{copy.adminHint}</p>
            <div className="flex flex-col gap-[var(--sp-1)]">
              <span className="type-label-strong">{copy.loginEmail}</span>
              <span>{result.superAdmin.email}</span>
            </div>
            <SecretField label={copy.tempPassword} value={result.superAdmin.temporaryPassword} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{copy.branchCodesHeading}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-[var(--sp-3)]">
            <p className="type-small text-muted-foreground">{copy.branchCodesHint}</p>
            <ul className="kit-facts">
              {result.branches.map((branch) => (
                <li key={branch.code}>
                  <span className="font-semibold">{branch.name}</span>
                  <code className="kit-code">{branch.accessCode}</code>
                  {branch.isMain ? (
                    <Badge variant="info">{staffCopy.hqUi.branches.mainBranch}</Badge>
                  ) : null}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>{copy.nextHeading}</CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="kit-next-steps">
            {[copy.next1, copy.next2, copy.next3].map((text, index) => (
              <li key={text}>
                <span className="kit-next-number" aria-hidden="true">
                  {index + 1}
                </span>
                {text}
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>
    </div>
  );
}
