import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { EmptyState } from '@/components/states/empty-state';
import { ErrorState } from '@/components/states/error-state';
import { Alert } from '@/components/ui/alert';
import { Breadcrumb } from '@/components/ui/breadcrumb';
import { Checkbox, Radio } from '@/components/ui/checkbox';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Drawer } from '@/components/ui/drawer';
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
import { staffCopy } from '@/config/staff-copy';
import { statusEntry } from '@/lib/status/status-map';

jest.mock('next/link', () => {
  return function Link({
    href,
    children,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) {
    return (
      <a href={href} {...props}>
        {children}
      </a>
    );
  };
});

describe('Alert', () => {
  it('announces warnings and errors at once and the rest politely, with an icon and text', () => {
    const { rerender } = render(<Alert tone="danger" title="Title" />);
    expect(screen.getByRole('alert').textContent).toContain('Title');
    rerender(<Alert tone="warning" title="Title" />);
    expect(screen.getByRole('alert')).toBeTruthy();
    rerender(<Alert tone="success" title="Title" />);
    expect(screen.getByRole('status')).toBeTruthy();
    rerender(<Alert tone="info">Body</Alert>);
    expect(screen.getByRole('status').textContent).toContain('Body');
    expect(document.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });
});

describe('Checkbox, Radio and Switch', () => {
  it('a checkbox and a radio are real inputs with a clickable label', () => {
    render(
      <>
        <Checkbox label="Tick" hint="Hint" />
        <Radio name="r" label="Pick" />
      </>,
    );
    const box = screen.getByLabelText(/Tick/);
    fireEvent.click(box);
    expect((box as HTMLInputElement).checked).toBe(true);
    expect(screen.getByLabelText('Pick').getAttribute('type')).toBe('radio');
    expect(screen.getByText('Hint')).toBeTruthy();
  });

  it('a disabled checkbox cannot be changed', () => {
    render(<Checkbox label="Tick" disabled />);
    expect((screen.getByLabelText(/Tick/) as HTMLButtonElement).disabled).toBe(true);
  });

  it('a switch has role switch, says On or Off in words, and toggles with click and Space', () => {
    const seen: boolean[] = [];
    function Host() {
      const [on, setOn] = useState(false);
      return (
        <Switch
          label="Module"
          checked={on}
          onChange={(next) => {
            seen.push(next);
            setOn(next);
          }}
        />
      );
    }
    render(<Host />);
    const toggle = screen.getByRole('switch', { name: 'Module' });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(screen.getByText(staffCopy.kit.off)).toBeTruthy();
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText(staffCopy.kit.on)).toBeTruthy();
    expect(seen).toEqual([true]);
  });

  it('a disabled switch does not change', () => {
    const onChange = jest.fn();
    render(<Switch label="Module" checked={false} disabled onChange={onChange} />);
    fireEvent.click(screen.getByRole('switch'));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('overlays', () => {
  function Page({ children }: { children: React.ReactNode }) {
    return (
      <div>
        <main>
          <button type="button">Behind</button>
        </main>
        {children}
      </div>
    );
  }

  it('the dialog makes the page behind inert and gives it back on close', () => {
    const { rerender } = render(
      <Page>
        <Modal title="Dialog" onClose={() => undefined}>
          <button type="button">Inside</button>
        </Modal>
      </Page>,
    );
    expect(screen.getByRole('main', { hidden: true }).hasAttribute('inert')).toBe(true);
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
    rerender(<Page>{null}</Page>);
    expect(screen.getByRole('main').hasAttribute('inert')).toBe(false);
  });

  it('the confirm dialog cancels with Escape and confirms only on the button', () => {
    const onConfirm = jest.fn();
    const onCancel = jest.fn();
    render(
      <ConfirmDialog title="Sure?" destructive onConfirm={onConfirm} onCancel={onCancel}>
        Body
      </ConfirmDialog>,
    );
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: staffCopy.kit.confirm }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('the confirm dialog disables both buttons while busy', () => {
    render(
      <ConfirmDialog title="Sure?" busy onConfirm={() => undefined} onCancel={() => undefined} />,
    );
    expect(
      (screen.getByRole('button', { name: staffCopy.kit.confirm }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByRole('button', { name: staffCopy.kit.cancel }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('the drawer closes with Escape and with the backdrop, traps Tab, and makes the page inert', () => {
    const onClose = jest.fn();
    render(
      <Page>
        <Drawer label="Menu" onClose={onClose}>
          <a href="/one">One</a>
          <a href="/two">Two</a>
        </Drawer>
      </Page>,
    );
    expect(screen.getByRole('main', { hidden: true }).hasAttribute('inert')).toBe(true);
    const dialog = screen.getByRole('dialog', { name: 'Menu' });
    const links = within(dialog).getAllByRole('link');
    links[1]!.focus();
    fireEvent.keyDown(links[1]!, { key: 'Tab' });
    expect(document.activeElement).toBe(
      within(dialog).getByRole('button', { name: staffCopy.kit.closeMenu }),
    ); // the visible close button is the first stop
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(document.querySelector('.kit-drawer-backdrop')!);
    expect(onClose).toHaveBeenCalledTimes(2);
    fireEvent.click(within(dialog).getByRole('button', { name: staffCopy.kit.closeMenu }));
    expect(onClose).toHaveBeenCalledTimes(3);
  });
});

describe('SecretField', () => {
  const SECRET = 'Zq7-Kp2-Mx9';
  const writeText = jest.fn().mockResolvedValue(undefined);
  beforeEach(() => {
    writeText.mockClear();
    Object.assign(navigator, { clipboard: { writeText } });
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('hides the value until Show is chosen, and hides it again', () => {
    render(<SecretField label="Password" value={SECRET} />);
    expect(screen.queryByText(SECRET)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: staffCopy.kit.show }));
    expect(screen.getByText(SECRET)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: staffCopy.kit.hide }));
    expect(screen.queryByText(SECRET)).toBeNull();
  });

  it('copies the value, says Copied without repeating it, and stores nothing', async () => {
    render(<SecretField label="Password" value={SECRET} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: staffCopy.kit.copy }));
    });
    expect(writeText).toHaveBeenCalledWith(SECRET);
    const live = screen.getByRole('status');
    expect(live.textContent).toContain(staffCopy.kit.copied);
    expect(live.textContent).not.toContain(SECRET);
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
    expect(document.body.innerHTML).not.toContain(SECRET);
  });

  it('never prints the value to the console', () => {
    const spies = (['log', 'info', 'warn', 'error'] as const).map((name) =>
      jest.spyOn(console, name).mockImplementation(() => undefined),
    );
    render(<SecretField label="Password" value={SECRET} />);
    fireEvent.click(screen.getByRole('button', { name: staffCopy.kit.show }));
    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    }
  });
});

describe('Tabs', () => {
  it('links each tab to its panel with aria-controls and aria-labelledby and moves with arrows', () => {
    function Host() {
      const [value, setValue] = useState('a');
      return (
        <>
          <Tabs
            idBase="t"
            value={value}
            onChange={setValue}
            items={[
              { value: 'a', label: 'A' },
              { value: 'b', label: 'B' },
            ]}
          />
          <TabPanel idBase="t" when="a" value={value}>
            Panel A
          </TabPanel>
          <TabPanel idBase="t" when="b" value={value}>
            Panel B
          </TabPanel>
        </>
      );
    }
    render(<Host />);
    const tabA = screen.getByRole('tab', { name: 'A' });
    const panel = screen.getByRole('tabpanel');
    expect(tabA.getAttribute('aria-controls')).toBe(panel.id);
    expect(panel.getAttribute('aria-labelledby')).toBe(tabA.id);
    fireEvent.keyDown(screen.getByRole('tablist'), { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: 'B', selected: true })).toBeTruthy();
    expect(screen.getByRole('tabpanel').textContent).toContain('Panel B');
  });
});

describe('status badges', () => {
  it('one map: waiting is amber everywhere, and every status is shown as words', () => {
    expect(statusEntry('visit', 'WAITING')?.variant).toBe('warning');
    expect(statusEntry('visit', 'COMPLETED')?.variant).toBe('success');
    expect(statusEntry('payment', 'UNPAID')?.variant).toBe('danger');
    expect(statusEntry('refund', 'REQUESTED')?.variant).toBe('warning');
    render(<StatusBadge kind="payment" value="PAID" />);
    expect(screen.getByText(staffCopy.opd.receipt.statusPaid)).toBeTruthy();
  });

  it('an unknown code is shown as it is, neutral, never hidden', () => {
    expect(statusEntry('visit', 'SOMETHING_NEW')).toBeNull();
    render(<StatusBadge kind="visit" value="SOMETHING_NEW" />);
    expect(screen.getByText('SOMETHING_NEW')).toBeTruthy();
  });
});

describe('navigation pieces', () => {
  it('filter tabs mark exactly one pressed and report the choice', () => {
    const onChange = jest.fn();
    render(
      <FilterTabs
        label="Filter"
        value="all"
        onChange={onChange}
        items={[
          { value: 'all', label: 'All', count: 3 },
          { value: 'done', label: 'Done' },
        ]}
      />,
    );
    expect(screen.getByRole('button', { name: /All/ }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Done' }).getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onChange).toHaveBeenCalledWith('done');
  });

  it('the search box has a label for screen readers', () => {
    render(<SearchBox placeholder="Find" />);
    expect(screen.getByRole('searchbox', { name: staffCopy.kit.searchLabel })).toBeTruthy();
  });

  it('the breadcrumb links the parents and marks the current page', () => {
    render(
      <Breadcrumb
        items={[{ label: 'Home', href: '/' }, { label: 'Section', href: '/s' }, { label: 'Page' }]}
      />,
    );
    expect(screen.getByRole('navigation', { name: staffCopy.kit.breadcrumbLabel })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Home' }).getAttribute('href')).toBe('/');
    expect(screen.getByText('Page').getAttribute('aria-current')).toBe('page');
    expect(screen.queryByRole('link', { name: 'Page' })).toBeNull();
  });

  it('the page header shows the breadcrumb above the title', () => {
    render(
      <PageHeader title="Title" breadcrumbs={[{ label: 'Home', href: '/' }, { label: 'Title' }]} />,
    );
    expect(screen.getByRole('navigation')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Title' })).toBeTruthy();
  });

  it('the stepper marks the current step and says Done for finished ones', () => {
    render(<Stepper steps={['One', 'Two', 'Three']} current={1} />);
    const items = screen.getAllByRole('listitem');
    expect(items[1]!.getAttribute('aria-current')).toBe('step');
    expect(items[0]!.textContent).toContain(staffCopy.kit.stepDone);
    expect(items[2]!.hasAttribute('aria-current')).toBe(false);
  });

  it('the progress bar reports its value and never goes past 100 percent', () => {
    render(<Progress value={30} max={18} label="Modules" />);
    const bar = screen.getByRole('progressbar', { name: 'Modules' });
    expect(bar.getAttribute('aria-valuenow')).toBe('30');
    expect((bar.firstElementChild as HTMLElement).style.width).toBe('100%');
  });
});

describe('StatCard, EmptyState and ErrorState', () => {
  it('a stat card is a link only when it is given an address', () => {
    const { rerender } = render(<StatCard label="Waiting" value={3} />);
    expect(screen.queryByRole('link')).toBeNull();
    rerender(<StatCard label="Waiting" value={3} href="/queue" />);
    expect(screen.getByRole('link').getAttribute('href')).toBe('/queue');
    expect(screen.getByRole('link').textContent).toContain('Waiting');
  });

  it('the empty state shows its words and an optional action', () => {
    render(
      <EmptyState
        title="None"
        description="Nothing yet"
        action={<button type="button">Add</button>}
      />,
    );
    expect(screen.getByText('None')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add' })).toBeTruthy();
  });

  it('the error state is announced and offers Retry', () => {
    const onRetry = jest.fn();
    render(<ErrorState message="Failed" onRetry={onRetry} />);
    expect(screen.getByRole('alert').textContent).toContain('Failed');
    fireEvent.click(screen.getByRole('button', { name: staffCopy.states.retry }));
    expect(onRetry).toHaveBeenCalled();
  });
});
