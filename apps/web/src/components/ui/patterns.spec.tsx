import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { DonutChart, LineChart, niceTop } from '@/components/dashboard/charts';
import { EmptyState } from '@/components/states/empty-state';
import { ActionList } from '@/components/ui/action-list';
import { ActionTiles } from '@/components/ui/action-tiles';
import { Badge } from '@/components/ui/badge';
import { BarList } from '@/components/ui/bar-list';
import { DateChip } from '@/components/ui/date-chip';
import { Drawer } from '@/components/ui/drawer';
import { FilterTabs } from '@/components/ui/filter-tabs';
import { FooterBar } from '@/components/ui/footer-bar';
import { FieldSpan, FormActions, FormGrid, FormSection } from '@/components/ui/form-blocks';
import { Modal } from '@/components/ui/modal';
import { Panel, PanelLink } from '@/components/ui/panel';
import { PersonAvatar, toneForId } from '@/components/ui/person-avatar';
import { PersonCell } from '@/components/ui/person-cell';
import { PersonHeader } from '@/components/ui/person-header';
import { QueuePanel } from '@/components/ui/queue-panel';
import { Segmented } from '@/components/ui/segmented';
import { StatCard } from '@/components/ui/stat-card';
import { StatRow } from '@/components/ui/stat-row';
import { Stepper } from '@/components/ui/stepper';
import { TableFooter } from '@/components/ui/table-footer';
import { TwoLine } from '@/components/ui/two-line';
import { VitalTile, VitalTiles } from '@/components/ui/vital-tile';
import { DetailsList, Workspace } from '@/components/ui/workspace';
import { staffCopy } from '@/config/staff-copy';

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

describe('number cards', () => {
  it('draws the tinted tile, stays stacked for money and links only with an address', () => {
    render(
      <StatRow layout="stacked" label="Numbers">
        <StatCard label="Visits" value={4} icon={<svg />} tone="amber" href="/queue" />
        <StatCard label="Collected" value="₹10.00" money />
      </StatRow>,
    );
    const link = screen.getByRole('link', { name: /Visits/ });
    expect(link.querySelector('.kit-stat-tile.tone-amber')).not.toBeNull();
    const money = screen.getByText('Collected').closest('[data-slot="stat-card"]')!;
    expect(money.getAttribute('data-layout')).toBe('stacked');
    expect(money.tagName).toBe('DIV');
    expect(screen.getByRole('group', { name: 'Numbers' })).toBeTruthy();
  });
});

describe('panel and action tiles', () => {
  it('names the panel by its heading and keeps the hint for screen readers', () => {
    render(
      <Panel title="Queue" hint="Who waits" action={<PanelLink href="/q">View queue</PanelLink>}>
        body
      </Panel>,
    );
    expect(screen.getByRole('region', { name: 'Queue' })).toBeTruthy();
    expect(screen.getByText('Who waits').className).toContain('sr-only');
    expect(screen.getByRole('link', { name: 'View queue' }).getAttribute('href')).toBe('/q');
  });

  it('fills the first tile only', () => {
    render(
      <ActionTiles
        items={[
          { key: 'a', label: 'Register', href: '/a' },
          { key: 'b', label: 'Find', href: '/b' },
        ]}
      />,
    );
    expect(screen.getByRole('link', { name: 'Register' }).className).toContain('ui-btn-default');
    expect(screen.getByRole('link', { name: 'Find' }).className).toContain('ui-btn-outline');
  });
});

describe('chips and tabs', () => {
  it('shows a count in its own chip and a dot unless it is a plain label', () => {
    render(
      <>
        <FilterTabs
          label="Filter"
          value="w"
          onChange={() => undefined}
          items={[{ value: 'w', label: 'Waiting', count: 7 }]}
        />
        <Badge variant="info">Admitted</Badge>
        <Badge dot={false}>Tag</Badge>
      </>,
    );
    expect(screen.getByRole('button', { name: 'Waiting 7' })).toBeTruthy();
    expect(document.querySelector('.kit-filter-count')?.textContent).toBe('7');
    expect(screen.getByText('Admitted').hasAttribute('data-dot')).toBe(true);
    expect(screen.getByText('Tag').hasAttribute('data-dot')).toBe(false);
  });

  it('presses one segment and reports a choice', () => {
    const onChange = jest.fn();
    render(
      <Segmented
        label="Mode"
        value="a"
        onChange={onChange}
        options={[
          { value: 'a', label: 'Walk in' },
          { value: 'b', label: 'Referred' },
        ]}
      />,
    );
    expect(screen.getByRole('button', { name: 'Walk in' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Referred' }));
    expect(onChange).toHaveBeenCalledWith('b');
  });
});

describe('people', () => {
  it('gives the same person the same calm tint, never green or teal', () => {
    expect(toneForId('patient-1')).toBe(toneForId('patient-1'));
    for (let i = 0; i < 40; i += 1) {
      expect(['blue', 'violet', 'amber', 'rose']).toContain(toneForId(`p${i}`));
    }
    render(<PersonAvatar id="p1" name="Asha Nair" label="Initials of Asha Nair" />);
    expect(screen.getByRole('img', { name: 'Initials of Asha Nair' }).textContent).toBe('AN');
  });

  it('links the name only when there is an address', () => {
    render(<PersonCell id="p1" name="Asha Nair" detail="F · 26 Y" href="/p/1" />);
    expect(screen.getByRole('link', { name: 'Asha Nair' }).getAttribute('href')).toBe('/p/1');
    expect(screen.getByText('F · 26 Y')).toBeTruthy();
  });

  it('shows the person, only the facts given, and the actions', () => {
    render(
      <PersonHeader
        id="p1"
        name="Asha Nair"
        line="UH-1 · 26 Y / Female"
        facts={[{ label: 'Consultant', value: 'Dr. Rao' }]}
        actions={<button type="button">View profile</button>}
      />,
    );
    const card = screen.getByRole('region', { name: 'Asha Nair' });
    expect(card.getAttribute('data-facts')).toBe('1');
    expect(within(card).getByText('Consultant')).toBeTruthy();
    expect(within(card).getByRole('button', { name: 'View profile' })).toBeTruthy();
  });

  it('lists who is being seen and who waits', () => {
    render(
      <QueuePanel
        title="Current queue"
        current={{ name: 'Neha', token: 'T-010' }}
        waitingTitle="Waiting (1)"
        rows={[{ key: '1', token: 'T-011', name: 'Arjun', time: '11:00' }]}
      />,
    );
    expect(screen.getByText('T-010')).toBeTruthy();
    expect(within(screen.getByRole('list')).getByText('Arjun')).toBeTruthy();
  });
});

describe('layout blocks', () => {
  it('marks the workspace layout and lists details as terms', () => {
    render(
      <Workspace layout="consult">
        <DetailsList rows={[{ label: 'Token', value: 'T-1' }]} />
      </Workspace>,
    );
    expect(document.querySelector('.ui-workspace')?.getAttribute('data-layout')).toBe('consult');
    expect(screen.getByRole('term').textContent).toBe('Token');
    expect(screen.getByRole('definition').textContent).toBe('T-1');
  });

  it('draws a vertical stepper with numbers, sub-labels and the current step', () => {
    render(
      <Stepper
        orientation="vertical"
        current={1}
        steps={[
          { label: 'Registration', detail: 'Registered' },
          { label: 'Vitals', detail: 'Now' },
          'Complete',
        ]}
      />,
    );
    const items = screen.getAllByRole('listitem');
    expect(items[0]!.textContent).toContain(staffCopy.kit.stepDone);
    expect(items[1]!.getAttribute('aria-current')).toBe('step');
    expect(items[2]!.querySelector('.kit-step-mark')?.textContent).toBe('3');
    expect(screen.getByText('Registered')).toBeTruthy();
  });

  it('puts an input in the place of a vital value', () => {
    render(
      <VitalTiles columns="consult">
        <VitalTile label="Pulse" value="82" unit="bpm" />
        <VitalTile label="Weight" unit="kg">
          <input aria-label="Weight" />
        </VitalTile>
      </VitalTiles>,
    );
    expect(screen.getByText('82')).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Weight' })).toBeTruthy();
  });

  it('builds a form section, a twelve-column field and a card footer', () => {
    render(
      <>
        <FormSection title="Patient">
          <FormGrid columns={12}>
            <FieldSpan span={3}>field</FieldSpan>
          </FormGrid>
        </FormSection>
        <FormActions footer info="Next UHID">
          <button type="button">Save</button>
        </FormActions>
        <FooterBar note="Saved">
          <button type="button">Print</button>
        </FooterBar>
        <TableFooter summary="Showing 2 of 2" />
        <TwoLine primary="Dr. Rao" secondary="General" />
      </>,
    );
    expect(screen.getByRole('region', { name: 'Patient' })).toBeTruthy();
    expect(screen.getByText('field').getAttribute('style')).toContain('--span: 3');
    expect(screen.getByText('Next UHID').className).toContain('form-actions-info');
    expect(screen.getByText('Saved')).toBeTruthy();
    expect(screen.getByText('Showing 2 of 2')).toBeTruthy();
    expect(screen.getByText('General').tagName).toBe('SMALL');
  });

  it('has a compact empty block, a date chip and action rows', () => {
    render(
      <>
        <EmptyState compact title="No tests ordered." />
        <DateChip date={new Date('2026-12-27T06:00:00Z')} />
        <ActionList
          items={[{ key: 'a', icon: <svg />, text: '2 waiting', action: <a href="/x">Open</a> }]}
        />
      </>,
    );
    expect(screen.getByText('No tests ordered.').closest('.ui-empty-compact')).not.toBeNull();
    expect(screen.getByText(/27 Dec/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open' })).toBeTruthy();
  });
});

describe('charts', () => {
  it('rounds the top of the scale to four equal round steps', () => {
    expect(niceTop(0)).toBe(4);
    expect(niceTop(9)).toBe(20);
    expect(niceTop(24)).toBe(40);
    expect(niceTop(103)).toBe(200);
    expect(niceTop(1_500_000)).toBe(2_000_000);
  });

  it('keeps every day pressable on the line and names only the first and last day', () => {
    render(
      <LineChart
        label="Visits"
        values={[1, 2, 3]}
        labels={['1 Dec', '2 Dec', '3 Dec']}
        hrefs={['/r?d=1', '/r?d=2', '/r?d=3']}
        startLabel="3 days ago"
        endLabel="Today"
      />,
    );
    const chart = screen.getByRole('group', { name: 'Visits' });
    expect(within(chart).getAllByRole('link')).toHaveLength(3);
    expect(within(chart).getByRole('link', { name: '2 Dec: 2' }).getAttribute('href')).toBe(
      '/r?d=2',
    );
    expect(within(chart).getByText('Today')).toBeTruthy();
  });

  it('shows shares in percent with the total in the middle and keeps the amounts', () => {
    render(
      <DonutChart
        label="Paid by"
        total="₹4.00"
        totalLabel="Total"
        slices={[
          { name: 'Cash', value: 100, amount: '₹1.00', href: '/c' },
          { name: 'Card', value: 300, amount: '₹3.00' },
        ]}
      />,
    );
    expect(screen.getByText('25%')).toBeTruthy();
    expect(screen.getByText('75%')).toBeTruthy();
    expect(screen.getByText('₹4.00')).toBeTruthy();
    expect(screen.getByText('₹3.00').className).toContain('sr-only');
    expect(screen.getByRole('link', { name: /Cash/ }).getAttribute('href')).toBe('/c');
  });

  it('writes the count at the right of each bar', () => {
    render(<BarList label="Doctors" items={[{ key: 'a', label: 'Dr. Rao', value: 4 }]} />);
    expect(within(screen.getByRole('list', { name: 'Doctors' })).getByText('4').tagName).toBe(
      'STRONG',
    );
  });
});

describe('dialogs', () => {
  it('has a wide size and a close button that is an icon named Close', () => {
    const onClose = jest.fn();
    render(
      <Modal title="Lines" wide onClose={onClose}>
        body
      </Modal>,
    );
    expect(screen.getByRole('dialog').className).toContain('modal-panel-wide');
    const close = screen.getByRole('button', { name: staffCopy.modal.close });
    expect(close.textContent).toBe('');
    fireEvent.click(close);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('slides a titled drawer in from the right with its footer', () => {
    const onClose = jest.fn();
    render(
      <Drawer label="Quick view" side="right" title="Asha" footer="foot" onClose={onClose}>
        body
      </Drawer>,
    );
    const drawer = screen.getByRole('dialog', { name: 'Quick view' });
    expect(within(drawer).getByRole('heading', { name: 'Asha' })).toBeTruthy();
    expect(within(drawer).getByText('foot')).toBeTruthy();
    fireEvent.click(within(drawer).getByRole('button', { name: staffCopy.modal.close }));
    expect(onClose).toHaveBeenCalled();
  });
});
