'use client';

import { Building2 } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Breadcrumb } from '@/components/ui/breadcrumb';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox, Radio } from '@/components/ui/checkbox';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DataTable } from '@/components/ui/data-table';
import { Drawer } from '@/components/ui/drawer';
import { EntityCard } from '@/components/ui/entity-card';
import { InputField, SelectField, TextareaField } from '@/components/ui/field';
import { FilterTabs } from '@/components/ui/filter-tabs';
import { Modal } from '@/components/ui/modal';
import { PageHeader } from '@/components/ui/page-header';
import { Progress } from '@/components/ui/progress';
import { SearchBox } from '@/components/ui/search-box';
import { SecretField } from '@/components/ui/secret-field';
import { StatCard } from '@/components/ui/stat-card';
import { StatusBadge } from '@/components/ui/status-badge';
import { Stepper } from '@/components/ui/stepper';
import { Switch } from '@/components/ui/switch';
import { TabPanel, Tabs } from '@/components/ui/tabs';
import { EmptyState } from '@/components/states/empty-state';
import { ErrorState } from '@/components/states/error-state';
import { CardsSkeleton, TableSkeleton } from '@/components/states/skeletons';
import { staffCopy } from '@/config/staff-copy';
import { fill } from '@/lib/opd/clinical-format';

const copy = staffCopy.kit.gallery;

type Force = 'hover' | 'focus';

/** One labelled cell. `force` paints the hover or focus look so it can be seen without a pointer. */
function Cell({ label, force, children }: { label: string; force?: Force; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-[var(--sp-2)]" data-force={force}>
      <span className="kit-gallery-state">{label}</span>
      {children}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="kit-gallery-section">
      <h2 className="type-section-title">{title}</h2>
      {children}
    </section>
  );
}

/** Shows the real height of a button and an input, read from the page, so the 36 and 44 rule can be seen. */
function ControlSizes() {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [heights, setHeights] = useState<{ button: number; input: number } | null>(null);
  useEffect(() => {
    const read = () =>
      setHeights({
        button: Math.round(buttonRef.current?.getBoundingClientRect().height ?? 0),
        input: Math.round(inputRef.current?.getBoundingClientRect().height ?? 0),
      });
    read();
    window.addEventListener('resize', read);
    return () => window.removeEventListener('resize', read);
  }, []);
  return (
    <>
      <p className="type-label text-muted-foreground">{copy.controlSizesNote}</p>
      <div className="kit-gallery-grid">
        <Cell
          label={heights ? fill(copy.measuredHeight, { px: heights.button }) : copy.stateDefault}
        >
          <Button ref={buttonRef}>{copy.sampleButton}</Button>
        </Cell>
        <Cell
          label={heights ? fill(copy.measuredHeight, { px: heights.input }) : copy.stateDefault}
        >
          <InputField ref={inputRef} label={copy.fieldLabel} placeholder={copy.fieldPlaceholder} />
        </Cell>
      </div>
    </>
  );
}

type Row = { id: string; name: string; status: string };

const ROWS: Row[] = [
  { id: '1', name: copy.sampleName, status: 'WAITING' },
  { id: '2', name: copy.sampleTitle, status: 'COMPLETED' },
];

export function KitGallery() {
  const [tab, setTab] = useState('one');
  const [filter, setFilter] = useState('all');
  const [on, setOn] = useState(true);
  const [dialog, setDialog] = useState<'none' | 'modal' | 'confirm' | 'drawer'>('none');
  const close = () => setDialog('none');
  const tabs = [
    { value: 'one', label: copy.tabOne },
    { value: 'two', label: copy.tabTwo },
    { value: 'three', label: copy.tabThree },
  ];
  const stateButtons = (variant: 'default' | 'outline' | 'danger' | 'ghost') => (
    <div className="kit-gallery-grid">
      <Cell label={copy.stateDefault}>
        <Button variant={variant}>{copy.sampleButton}</Button>
      </Cell>
      <Cell label={copy.stateHover} force="hover">
        <Button variant={variant}>{copy.sampleButton}</Button>
      </Cell>
      <Cell label={copy.stateFocus} force="focus">
        <Button variant={variant}>{copy.sampleButton}</Button>
      </Cell>
      <Cell label={copy.stateDisabled}>
        <Button variant={variant} disabled>
          {copy.sampleButton}
        </Button>
      </Cell>
      <Cell label={copy.stateLoading}>
        <Button variant={variant} disabled aria-busy="true">
          {staffCopy.kit.loading}…
        </Button>
      </Cell>
    </div>
  );

  return (
    <div className="kit-gallery">
      <PageHeader
        title={copy.title}
        description={copy.intro}
        breadcrumbs={[
          { label: copy.crumbHome, href: '/' },
          { label: copy.crumbSection, href: '/' },
          { label: copy.crumbPage },
        ]}
      />

      <Section title={copy.sectionControlSizes}>
        <ControlSizes />
      </Section>

      <Section title={copy.sectionButtons}>
        {stateButtons('default')}
        {stateButtons('outline')}
        {stateButtons('danger')}
        {stateButtons('ghost')}
      </Section>

      <Section title={copy.sectionBadges}>
        <div className="kit-gallery-row">
          <Badge variant="success">{copy.sampleName}</Badge>
          <Badge variant="warning">{copy.sampleName}</Badge>
          <Badge variant="info">{copy.sampleName}</Badge>
          <Badge variant="neutral">{copy.sampleName}</Badge>
          <Badge variant="danger">{copy.sampleName}</Badge>
        </div>
        <div className="kit-gallery-row">
          <StatusBadge kind="visit" value="WAITING" />
          <StatusBadge kind="visit" value="IN_CONSULTATION" />
          <StatusBadge kind="visit" value="COMPLETED" />
          <StatusBadge kind="visit" value="CANCELLED" />
          <StatusBadge kind="payment" value="PAID" />
          <StatusBadge kind="payment" value="PART_PAID" />
          <StatusBadge kind="payment" value="UNPAID" />
          <StatusBadge kind="refund" value="REQUESTED" />
          <StatusBadge kind="refund" value="APPROVED" />
          <StatusBadge kind="refund" value="REJECTED" />
        </div>
      </Section>

      <Section title={copy.sectionAlerts}>
        <Alert tone="info" title={copy.sampleTitle}>
          {copy.sampleBody}
        </Alert>
        <Alert tone="success" title={copy.sampleTitle}>
          {copy.sampleBody}
        </Alert>
        <Alert tone="warning" title={copy.sampleTitle}>
          {copy.sampleBody}
        </Alert>
        <Alert tone="danger" title={copy.sampleTitle}>
          {copy.sampleBody}
        </Alert>
      </Section>

      <Section title={copy.sectionFields}>
        <div className="kit-gallery-grid">
          <Cell label={copy.stateDefault}>
            <InputField
              label={copy.fieldLabel}
              placeholder={copy.fieldPlaceholder}
              hint={copy.sampleHint}
            />
          </Cell>
          <Cell label={copy.stateFocus} force="focus">
            <InputField label={copy.fieldLabel} placeholder={copy.fieldPlaceholder} />
          </Cell>
          <Cell label={copy.stateDisabled}>
            <InputField label={copy.fieldLabel} placeholder={copy.fieldPlaceholder} disabled />
          </Cell>
          <Cell label={copy.stateError}>
            <InputField
              label={copy.fieldLabel}
              defaultValue={copy.sampleValue}
              error={copy.sampleError}
            />
          </Cell>
          <Cell label={copy.stateDefault}>
            <SelectField label={copy.fieldLabel} defaultValue="a">
              <option value="a">{copy.tabOne}</option>
              <option value="b">{copy.tabTwo}</option>
            </SelectField>
          </Cell>
          <Cell label={copy.stateDefault}>
            <TextareaField label={copy.fieldLabel} placeholder={copy.fieldPlaceholder} />
          </Cell>
        </div>
        <div className="kit-gallery-row">
          <Checkbox label={copy.sampleName} hint={copy.sampleHint} defaultChecked />
          <Checkbox label={copy.sampleName} />
          <Checkbox label={copy.sampleName} disabled />
          <Radio name="kit-radio" label={copy.tabOne} defaultChecked />
          <Radio name="kit-radio" label={copy.tabTwo} />
          <Radio name="kit-radio" label={copy.tabThree} disabled />
        </div>
        <div className="kit-gallery-row">
          <Switch checked={on} onChange={setOn} label={copy.sampleName} />
          <Switch checked={!on} onChange={(next) => setOn(!next)} label={copy.sampleName} />
          <Switch checked={false} onChange={() => undefined} label={copy.sampleName} disabled />
          <Cell label={copy.stateFocus} force="focus">
            <Switch checked onChange={() => undefined} label={copy.sampleName} />
          </Cell>
        </div>
      </Section>

      <Section title={copy.sectionSecret}>
        <SecretField label={copy.sampleName} value={copy.sampleSecret} />
      </Section>

      <Section title={copy.sectionCards}>
        <div className="kit-gallery-grid">
          <Cell label={copy.stateDefault}>
            <StatCard label={copy.sampleName} value={copy.sampleValue} hint={copy.sampleHint} />
          </Cell>
          <Cell label={copy.stateHover} force="hover">
            <StatCard label={copy.sampleName} value={copy.sampleValue} href="/" />
          </Cell>
          <Cell label={copy.stateFocus} force="focus">
            <StatCard label={copy.sampleName} value={copy.sampleValue} href="/" />
          </Cell>
          <Cell label={copy.stateLoading}>
            <CardsSkeleton count={1} />
          </Cell>
        </div>
        <div className="kit-gallery-grid">
          <EntityCard
            icon={<Building2 className="size-4" />}
            title={copy.sampleTitle}
            status={<Badge variant="success">{copy.sampleName}</Badge>}
            actions={
              <>
                <Button variant="outline" size="sm">
                  {copy.editAction}
                </Button>
                <Button variant="outline" size="sm" disabled>
                  {copy.editAction}
                </Button>
              </>
            }
          >
            <p className="type-label text-muted-foreground">{copy.sampleBody}</p>
            <Progress value={4} max={6} label={copy.sampleName} />
          </EntityCard>
          <Card>
            <CardHeader>
              <CardTitle>{copy.sampleTitle}</CardTitle>
            </CardHeader>
            <CardContent>{copy.sampleBody}</CardContent>
          </Card>
        </div>
      </Section>

      <Section title={copy.sectionNavigation}>
        <Tabs idBase="kit" items={tabs} value={tab} onChange={setTab} />
        <TabPanel idBase="kit" when="one" value={tab}>
          <p className="type-label">{copy.tabOne}</p>
        </TabPanel>
        <TabPanel idBase="kit" when="two" value={tab}>
          <p className="type-label">{copy.tabTwo}</p>
        </TabPanel>
        <TabPanel idBase="kit" when="three" value={tab}>
          <p className="type-label">{copy.tabThree}</p>
        </TabPanel>
        <FilterTabs
          label={copy.sectionNavigation}
          value={filter}
          onChange={setFilter}
          items={[
            { value: 'all', label: copy.filterAll, count: 6 },
            { value: 'waiting', label: copy.filterWaiting, count: 3 },
            { value: 'done', label: copy.filterDone, count: 2 },
          ]}
        />
        <div className="kit-gallery-grid">
          <Cell label={copy.stateDefault}>
            <SearchBox placeholder={copy.fieldPlaceholder} />
          </Cell>
          <Cell label={copy.stateDisabled}>
            <SearchBox placeholder={copy.fieldPlaceholder} disabled />
          </Cell>
        </div>
        <Breadcrumb
          items={[
            { label: copy.crumbHome, href: '/' },
            { label: copy.crumbSection, href: '/' },
            { label: copy.crumbPage },
          ]}
        />
        <Stepper steps={[copy.stepOne, copy.stepTwo, copy.stepThree]} current={1} />
        <Progress value={12} max={18} label={copy.sampleName} />
      </Section>

      <Section title={copy.sectionTable}>
        <DataTable<Row>
          caption={copy.tableCaption}
          rows={ROWS}
          columns={[
            { id: 'name', header: copy.columnName, cell: (row) => row.name },
            {
              id: 'status',
              header: copy.columnStatus,
              cell: (row) => <StatusBadge kind="visit" value={row.status} />,
            },
          ]}
        />
        <Cell label={copy.stateLoading}>
          <TableSkeleton rows={2} />
        </Cell>
        <Cell label={copy.stateEmpty}>
          <EmptyState title={copy.sampleTitle} description={copy.sampleBody} />
        </Cell>
      </Section>

      <Section title={copy.sectionOverlays}>
        <div className="kit-gallery-row">
          <Button variant="outline" onClick={() => setDialog('modal')}>
            {copy.openDialog}
          </Button>
          <Button variant="outline" onClick={() => setDialog('confirm')}>
            {copy.openConfirm}
          </Button>
          <Button variant="outline" onClick={() => setDialog('drawer')}>
            {copy.openDrawer}
          </Button>
        </div>
      </Section>

      <Section title={copy.sectionStates}>
        <div className="kit-gallery-grid">
          <Cell label={copy.stateEmpty}>
            <EmptyState title={copy.sampleTitle} description={copy.sampleBody} />
          </Cell>
          <Cell label={copy.stateError}>
            <ErrorState message={copy.sampleError} onRetry={() => undefined} />
          </Cell>
          <Cell label={copy.stateLoading}>
            <CardsSkeleton count={2} />
          </Cell>
        </div>
      </Section>

      {dialog === 'modal' ? (
        <Modal title={copy.sampleTitle} onClose={close}>
          <p className="type-label">{copy.sampleBody}</p>
        </Modal>
      ) : null}
      {dialog === 'confirm' ? (
        <ConfirmDialog title={copy.confirmTitle} destructive onConfirm={close} onCancel={close}>
          {copy.confirmBody}
        </ConfirmDialog>
      ) : null}
      {dialog === 'drawer' ? (
        <Drawer label={copy.sampleTitle} onClose={close}>
          <div className="p-[var(--sp-4)]">
            <Button variant="outline" onClick={close}>
              {staffCopy.kit.closeMenu}
            </Button>
          </div>
        </Drawer>
      ) : null}
    </div>
  );
}
