import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { HqHospital } from '@/components/admin/hq-hospital';
import { OnboardDone } from '@/components/admin/onboard-done';
import { staffCopy } from '@/config/staff-copy';
import type { IndigoHospitalRow, IndigoOverview, OnboardResult } from '@/lib/indigo/types';

const saveModulesMock = jest.fn();
const saveBranchMock = jest.fn();
const updateBranchMock = jest.fn();
const goToMock = jest.fn();
jest.mock('@/lib/indigo/client', () => ({
  activateDesign: jest.fn(),
  createSuperAdmin: jest.fn(),
  resetSuperAdmin: jest.fn(),
  setHospitalLogo: jest.fn(),
  createHospitalBranch: jest.fn(),
  updateHospitalBranch: (...a: unknown[]) => updateBranchMock(...a),
  saveHospitalModules: (...a: unknown[]) => saveModulesMock(...a),
}));
jest.mock('@/lib/indigo/library', () => ({
  runStarter: jest.fn(),
  loadWhatsappSender: jest.fn(() =>
    Promise.resolve({
      ok: true,
      data: { channel: 'WHATSAPP', state: 'NOT_SET_UP', endsWith: null },
    }),
  ),
  saveWhatsappSender: jest.fn(),
  clearWhatsappSender: jest.fn(),
  saveBranchModules: (...a: unknown[]) => saveBranchMock(...a),
}));
jest.mock('@/lib/auth/navigate', () => ({
  reloadPage: jest.fn(),
  goToAddress: (...a: unknown[]) => goToMock(...a),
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

const m = staffCopy.hqUi.matrix;
const b = staffCopy.hqUi.branches;
const hq = staffCopy.admin.hq;
const catalog = [
  { code: 'OPD', name: 'Outpatient' },
  { code: 'LAB', name: 'Laboratory' },
  { code: 'IPD', name: 'Inpatient' },
];
const hospital: IndigoHospitalRow = {
  id: 'h1',
  code: 'DEMO',
  name: 'Demo Hospital',
  status: 'ACTIVE',
  isActive: true,
  isTest: false,
  modules: ['OPD', 'LAB'],
  branches: [
    {
      id: 'b1',
      code: 'MAIN',
      name: 'Main Branch',
      isMain: true,
      isActive: true,
      accessCode: 'demo-main',
      modules: ['OPD', 'LAB'],
    },
    {
      id: 'b2',
      code: 'EAST',
      name: 'East Wing',
      isMain: false,
      isActive: true,
      accessCode: 'demo-east',
      modules: ['OPD'],
    },
    {
      id: 'b3',
      code: 'OLD',
      name: 'Old Wing',
      isMain: false,
      isActive: false,
      accessCode: 'demo-old',
      modules: [],
    },
  ],
};
const ALL_PERMISSIONS = [
  'hq.hospitals.view',
  'hq.modules',
  'hq.branches',
  'hq.onboard',
  'hq.print',
  'hq.superadmin.reset',
];
const overview = (permissions: string[]): IndigoOverview => ({
  canManage: permissions.includes('hq.onboard'),
  permissions,
  moduleCatalog: catalog,
  items: [hospital],
});

function page(permissions: string[], initialTab = 'modules', row: IndigoHospitalRow = hospital) {
  return render(
    <HqHospital
      hospital={row}
      overview={overview(permissions)}
      counts={null}
      library={null}
      active={null}
      superAdmins={null}
      initialTab={initialTab}
    />,
  );
}

const cell = (module: string, branch: string) =>
  screen.getByRole('switch', { name: `${module}, ${branch}` });
const hospitalCell = (module: string) =>
  screen.getByRole('switch', { name: `${module}, whole hospital` });

/** Waits until the page no longer holds back a leave (the parent has heard that nothing is unsaved). */
async function settled(): Promise<void> {
  await waitFor(() => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });
}

beforeEach(() => {
  saveModulesMock.mockReset().mockResolvedValue({ ok: true, data: { moduleCodes: [] } });
  saveBranchMock.mockReset().mockResolvedValue({ ok: true, data: { moduleCodes: [] } });
  updateBranchMock.mockReset();
  goToMock.mockReset();
  window.history.replaceState(null, '', '/admin/hospitals/h1');
});

describe('the Modules matrix', () => {
  it('lists ALL modules of the catalog in every branch; one the hospital does not hold is greyed', () => {
    page(ALL_PERMISSIONS);
    expect(screen.getByText('Outpatient')).toBeTruthy();
    expect(screen.getByText('Laboratory')).toBeTruthy();
    expect(screen.getByText('Inpatient')).toBeTruthy();
    const ipd = cell('Inpatient', 'Main Branch') as HTMLButtonElement;
    expect(ipd.disabled).toBe(true);
    expect(ipd.textContent).toContain(m.notSubscribed);
    expect(hospitalCell('Inpatient').getAttribute('aria-checked')).toBe('false');
    expect((cell('Outpatient', 'Main Branch') as HTMLButtonElement).disabled).toBe(false);
    // a switched-off branch is shown and cannot be changed
    expect((cell('Outpatient', 'Old Wing') as HTMLButtonElement).disabled).toBe(true);
  });

  it('counts the enabled cells of the active branches with a progress bar', () => {
    page(ALL_PERMISSIONS);
    // 2 active branches x 3 modules = 6 cells; Main has OPD+LAB, East has OPD = 3 on
    expect(screen.getByText('3 / 6 enabled')).toBeTruthy();
    const bar = screen.getByRole('progressbar', { name: m.progressLabel });
    expect(bar.getAttribute('aria-valuenow')).toBe('3');
    expect(bar.getAttribute('aria-valuemax')).toBe('6');
  });

  it('a change is only a draft: Save and Discard wake up, Discard puts everything back', () => {
    page(ALL_PERMISSIONS);
    expect((screen.getByRole('button', { name: m.save }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(cell('Laboratory', 'East Wing'));
    expect(cell('Laboratory', 'East Wing').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText('4 / 6 enabled')).toBeTruthy();
    expect((screen.getByRole('button', { name: m.save }) as HTMLButtonElement).disabled).toBe(
      false,
    );
    expect(screen.getByText(m.unsavedHint)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: m.discard }));
    expect(cell('Laboratory', 'East Wing').getAttribute('aria-checked')).toBe('false');
    expect(screen.getByText(m.savedAll)).toBeTruthy();
    expect(saveBranchMock).not.toHaveBeenCalled();
  });

  it('asks before a module is switched off (one cell, a whole row, the hospital) and Cancel keeps it on', () => {
    page(ALL_PERMISSIONS);
    fireEvent.click(cell('Outpatient', 'East Wing'));
    expect(
      screen.getByRole('dialog', { name: 'Switch off Outpatient for East Wing?' }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: staffCopy.kit.cancel }));
    expect(cell('Outpatient', 'East Wing').getAttribute('aria-checked')).toBe('true');

    fireEvent.click(cell('Outpatient', 'East Wing'));
    fireEvent.click(screen.getByRole('button', { name: m.confirmOff }));
    expect(cell('Outpatient', 'East Wing').getAttribute('aria-checked')).toBe('false');

    fireEvent.click(hospitalCell('Laboratory'));
    expect(
      screen.getByRole('dialog', { name: 'Switch off Laboratory for the whole hospital?' }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: staffCopy.kit.cancel }));
    expect(hospitalCell('Laboratory').getAttribute('aria-checked')).toBe('true');

    const row = screen.getByText('Outpatient').closest('tr')!;
    fireEvent.click(within(row).getByRole('button', { name: m.turnAllOn }));
    // Outpatient was on in Main only (East was just switched off), so Turn all on switches East on again
    expect(cell('Outpatient', 'East Wing').getAttribute('aria-checked')).toBe('true');
    fireEvent.click(within(row).getByRole('button', { name: m.turnAllOff }));
    expect(
      screen.getByRole('dialog', { name: 'Turn Outpatient off in all branches?' }),
    ).toBeTruthy();
  });

  it('switching a module on for the hospital switches it on in every active branch, not in a switched-off one', () => {
    page(ALL_PERMISSIONS);
    fireEvent.click(hospitalCell('Inpatient'));
    expect(cell('Inpatient', 'Main Branch').getAttribute('aria-checked')).toBe('true');
    expect(cell('Inpatient', 'East Wing').getAttribute('aria-checked')).toBe('true');
    expect(cell('Inpatient', 'Old Wing').getAttribute('aria-checked')).toBe('false');
  });

  it('Save sends the hospital modules first, then only the branches that changed', async () => {
    page(ALL_PERMISSIONS);
    fireEvent.click(hospitalCell('Inpatient'));
    fireEvent.click(cell('Inpatient', 'East Wing')); // off again in East (opens the question)
    fireEvent.click(screen.getByRole('button', { name: m.confirmOff }));
    fireEvent.click(screen.getByRole('button', { name: m.save }));
    await waitFor(() => expect(screen.getByText(m.savedOk)).toBeTruthy());
    expect(saveModulesMock).toHaveBeenCalledTimes(1);
    expect(saveModulesMock).toHaveBeenCalledWith('h1', ['OPD', 'LAB', 'IPD']);
    // Main gets IPD from the server rule (no extra call needed); East is OPD only: after the server rule it
    // would hold OPD+IPD, so it needs one call to set it back to OPD
    expect(saveBranchMock).toHaveBeenCalledTimes(1);
    expect(saveBranchMock).toHaveBeenCalledWith('h1', 'b2', ['OPD']);
    expect(saveModulesMock.mock.invocationCallOrder[0]).toBeLessThan(
      saveBranchMock.mock.invocationCallOrder[0]!,
    );
  });

  it('refuses to save a branch with no module, or a hospital with none', () => {
    page(ALL_PERMISSIONS);
    fireEvent.click(cell('Outpatient', 'East Wing'));
    fireEvent.click(screen.getByRole('button', { name: m.confirmOff }));
    expect(screen.getByText(m.atLeastOne)).toBeTruthy();
    expect((screen.getByRole('button', { name: m.save }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows the API error and keeps the draft when a save fails', async () => {
    saveBranchMock.mockResolvedValue({ ok: false, status: 403, code: 'FORBIDDEN' });
    page(ALL_PERMISSIONS);
    fireEvent.click(cell('Laboratory', 'East Wing'));
    fireEvent.click(screen.getByRole('button', { name: m.save }));
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    expect(cell('Laboratory', 'East Wing').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText(m.unsavedHint)).toBeTruthy();
  });

  it('after a hospital-level save the Branches tab shows the new module at once, without a reload', async () => {
    page(ALL_PERMISSIONS);
    fireEvent.click(hospitalCell('Inpatient'));
    fireEvent.click(screen.getByRole('button', { name: m.save }));
    await waitFor(() => expect(screen.getByText(m.savedOk)).toBeTruthy());
    await settled();
    fireEvent.click(screen.getByRole('tab', { name: hq.tabBranches }));
    fireEvent.click(screen.getByRole('button', { name: b.viewCards }));
    const card = screen.getByText('Main Branch').closest('article')!;
    expect(card.textContent).toContain('Inpatient');
    expect(card.textContent).toContain('3 of 3 modules enabled');
  });
});

describe('permissions on the hospital page', () => {
  it('HQ Admin (all ticks): can edit the matrix, branches and the starter masters', () => {
    page(ALL_PERMISSIONS);
    expect(screen.getByRole('button', { name: m.save })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: m.turnAllOn }).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: staffCopy.setup.starterRun })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: hq.tabBranches }));
    expect(screen.getAllByRole('button', { name: staffCopy.admin.console.branchEdit }).length).toBe(
      3,
    );
    expect(screen.getAllByRole('button', { name: b.newCode }).length).toBe(3);
    expect(screen.getByRole('button', { name: staffCopy.admin.console.branchAdd })).toBeTruthy();
  });

  it('HQ Staff WITHOUT hq.modules sees the matrix but cannot change it', () => {
    page(['hq.hospitals.view']);
    expect(screen.getByText(m.readOnly)).toBeTruthy();
    for (const sw of screen.getAllByRole('switch')) {
      expect((sw as HTMLButtonElement).disabled).toBe(true);
    }
    expect(screen.queryByRole('button', { name: m.save })).toBeNull();
    expect(screen.queryByRole('button', { name: m.discard })).toBeNull();
    expect(screen.queryByRole('button', { name: m.turnAllOn })).toBeNull();
    expect(screen.queryByRole('button', { name: staffCopy.setup.starterRun })).toBeNull();
  });

  it('HQ Staff WITH hq.modules can change modules but gets no starter button without hq.onboard', () => {
    page(['hq.hospitals.view', 'hq.modules']);
    expect(screen.getByRole('button', { name: m.save })).toBeTruthy();
    expect(screen.queryByRole('button', { name: staffCopy.setup.starterRun })).toBeNull();
    page(['hq.hospitals.view', 'hq.modules', 'hq.onboard']);
    expect(screen.getAllByRole('button', { name: staffCopy.setup.starterRun }).length).toBe(1);
  });

  it('HQ Staff without hq.branches sees the branches but has no Edit, New code, Switch off or Add', () => {
    page(['hq.hospitals.view'], 'branches');
    expect(screen.getByText('Main Branch')).toBeTruthy();
    expect(screen.queryByRole('button', { name: staffCopy.admin.console.branchEdit })).toBeNull();
    expect(screen.queryByRole('button', { name: b.newCode })).toBeNull();
    expect(
      screen.queryByRole('button', { name: staffCopy.admin.console.branchSwitchOff }),
    ).toBeNull();
    expect(screen.queryByRole('button', { name: staffCopy.admin.console.branchAdd })).toBeNull();
    // the Modules shortcut is only a tab switch
    expect(screen.getAllByRole('button', { name: b.modules }).length).toBe(3);
  });

  it('shows no access code when the data holds none (HQ Staff never receive them)', () => {
    const noCodes: IndigoHospitalRow = {
      ...hospital,
      branches: hospital.branches.map(({ accessCode: _removed, ...rest }) => rest),
    };
    page(['hq.hospitals.view'], 'branches', noCodes);
    expect(screen.queryByText('demo-main')).toBeNull();
    expect(screen.queryByText(staffCopy.admin.console.branchAccessCode)).toBeNull();
  });
});

describe('the Branches panel', () => {
  it('searches by name, code and access code, and switches to a table', () => {
    page(ALL_PERMISSIONS, 'branches');
    expect(screen.getByText(staffCopy.hqUi.branches.workspaces.replace('{n}', '3'))).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox', { name: b.search }), {
      target: { value: 'east' },
    });
    expect(screen.queryByText('Main Branch')).toBeNull();
    expect(screen.getByText('East Wing')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox', { name: b.search }), {
      target: { value: 'zzz' },
    });
    expect(screen.getByText(b.noMatch)).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox', { name: b.search }), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: b.viewTable }));
    expect(screen.getByRole('table')).toBeTruthy();
    expect(screen.getAllByRole('row').length).toBe(4);
  });

  it('New code opens a dialog on the access code and saves through the HQ route', async () => {
    updateBranchMock.mockResolvedValue({
      ok: true,
      data: {
        id: 'b2',
        code: 'EAST',
        name: 'East Wing',
        accessCode: 'east-new',
        isMain: false,
        isActive: true,
      },
    });
    page(ALL_PERMISSIONS, 'branches');
    fireEvent.click(screen.getByRole('button', { name: b.viewCards }));
    const east = screen.getByText('East Wing').closest('article')!;
    fireEvent.click(within(east).getByRole('button', { name: b.newCode }));
    const dialog = screen.getByRole('dialog', { name: b.newCodeTitle });
    const code = within(dialog).getByLabelText(staffCopy.admin.console.branchAccessCode, {
      exact: false,
    });
    expect(document.activeElement).toBe(code);
    fireEvent.change(code, { target: { value: 'east-new' } });
    fireEvent.click(
      within(dialog).getByRole('button', { name: staffCopy.admin.console.branchSave }),
    );
    await waitFor(() =>
      expect(updateBranchMock).toHaveBeenCalledWith('h1', 'b2', {
        name: 'East Wing',
        accessCode: 'east-new',
      }),
    );
    await waitFor(() => expect(screen.getByText('east-new')).toBeTruthy());
  });
});

describe('tabs in the address', () => {
  it('opens the tab named in the address (a shared link) and falls back to Overview for nonsense', () => {
    const { unmount } = page(ALL_PERMISSIONS, 'modules');
    expect(screen.getByRole('tab', { name: hq.tabModules }).getAttribute('aria-selected')).toBe(
      'true',
    );
    unmount();
    page(ALL_PERMISSIONS, 'does-not-exist');
    expect(screen.getByRole('tab', { name: hq.tabOverview }).getAttribute('aria-selected')).toBe(
      'true',
    );
  });

  it('a tab click writes ?tab= to the address, and Back (popstate) returns to the earlier tab', () => {
    page(ALL_PERMISSIONS, 'overview');
    fireEvent.click(screen.getByRole('tab', { name: hq.tabBranches }));
    expect(window.location.search).toBe('?tab=branches');
    window.history.replaceState(null, '', '/admin/hospitals/h1?tab=overview');
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(screen.getByRole('tab', { name: hq.tabOverview }).getAttribute('aria-selected')).toBe(
      'true',
    );
  });

  it('the tabs are linked to their panel for screen readers', () => {
    page(ALL_PERMISSIONS, 'branches');
    const tab = screen.getByRole('tab', { name: hq.tabBranches });
    const panel = screen.getByRole('tabpanel');
    expect(tab.getAttribute('aria-controls')).toBe(panel.id);
    expect(panel.getAttribute('aria-labelledby')).toBe(tab.id);
  });
});

describe('unsaved changes', () => {
  it('while the matrix has changes: the browser is asked before closing, and a tab switch asks first', () => {
    page(ALL_PERMISSIONS);
    const calm = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(calm);
    expect(calm.defaultPrevented).toBe(false);

    fireEvent.click(cell('Laboratory', 'East Wing'));
    const asked = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(asked);
    expect(asked.defaultPrevented).toBe(true);

    fireEvent.click(screen.getByRole('tab', { name: hq.tabBranches }));
    expect(screen.getByRole('dialog', { name: staffCopy.hqUi.unsaved.title })).toBeTruthy();
    expect(screen.getByRole('tab', { name: hq.tabModules }).getAttribute('aria-selected')).toBe(
      'true',
    );
    fireEvent.click(screen.getByRole('button', { name: staffCopy.hqUi.unsaved.stay }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(cell('Laboratory', 'East Wing').getAttribute('aria-checked')).toBe('true');

    fireEvent.click(screen.getByRole('tab', { name: hq.tabBranches }));
    fireEvent.click(screen.getByRole('button', { name: staffCopy.hqUi.unsaved.leave }));
    expect(screen.getByRole('tab', { name: hq.tabBranches }).getAttribute('aria-selected')).toBe(
      'true',
    );
  });

  it('a click on a link to another page asks first; Leave goes there, Stay does not', () => {
    page(ALL_PERMISSIONS);
    fireEvent.click(cell('Laboratory', 'East Wing'));
    const link = document.querySelector('a[href="/admin"]')!;
    fireEvent.click(link);
    expect(screen.getByRole('dialog', { name: staffCopy.hqUi.unsaved.title })).toBeTruthy();
    expect(goToMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: staffCopy.hqUi.unsaved.stay }));
    expect(goToMock).not.toHaveBeenCalled();
    fireEvent.click(link);
    fireEvent.click(screen.getByRole('button', { name: staffCopy.hqUi.unsaved.leave }));
    expect(goToMock).toHaveBeenCalledWith('/admin');
  });

  it('no question when nothing changed, or after Discard or Save', async () => {
    page(ALL_PERMISSIONS);
    fireEvent.click(screen.getByRole('tab', { name: hq.tabBranches }));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: hq.tabModules }));
    fireEvent.click(cell('Laboratory', 'East Wing'));
    fireEvent.click(screen.getByRole('button', { name: m.save }));
    await waitFor(() => expect(screen.getByText(m.savedOk)).toBeTruthy());
    await settled();
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });
});

describe('the onboarding result', () => {
  const result: OnboardResult = {
    hospital: { id: 'h9', code: 'NEWCO', name: 'New Co' },
    branches: [
      { code: 'MAIN', name: 'Main Branch', accessCode: 'newco-main', isMain: true },
      { code: 'EAST', name: 'East Wing', accessCode: 'newco-east', isMain: false },
    ],
    superAdmin: { id: 'u1', email: 'boss@example.test', temporaryPassword: 'Zq7-Secret-Pass' },
    nextStep: 'npm run hospital:starter -- --hospital NEWCO',
  };

  it('masks the one-time password, never stores it, and removes it when the screen is left', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    window.localStorage.clear();
    window.sessionStorage.clear();
    const logs = (['log', 'info', 'warn', 'error'] as const).map((n) =>
      jest.spyOn(console, n).mockImplementation(() => undefined),
    );
    const { unmount } = render(
      <OnboardDone result={result} moduleCount={2} onAnother={() => undefined} />,
    );
    expect(document.body.textContent).not.toContain('Zq7-Secret-Pass');
    fireEvent.click(screen.getByRole('button', { name: staffCopy.kit.show }));
    expect(document.body.textContent).toContain('Zq7-Secret-Pass');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: staffCopy.kit.copy }));
    });
    expect(writeText).toHaveBeenCalledWith('Zq7-Secret-Pass');
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
    expect(window.location.href).not.toContain('Zq7');
    for (const spy of logs) {
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    }
    unmount();
    expect(document.body.textContent).not.toContain('Zq7-Secret-Pass');
  });

  it('shows the summary, the branch codes, our own next steps (not the CLI sentence) and three buttons', () => {
    const another = jest.fn();
    render(<OnboardDone result={result} moduleCount={2} onAnother={another} />);
    expect(screen.getByText('New Co is ready')).toBeTruthy();
    expect(screen.getByText('Branches set up: 2 · Modules enabled: 2')).toBeTruthy();
    expect(screen.getByText('newco-main')).toBeTruthy();
    expect(screen.getByText('newco-east')).toBeTruthy();
    expect(screen.getByText(staffCopy.hqUi.done.next1)).toBeTruthy();
    expect(screen.queryByText(/hospital:starter/)).toBeNull();
    expect(
      screen.getByRole('link', { name: staffCopy.hqUi.done.openHospital }).getAttribute('href'),
    ).toBe('/admin/hospitals/h9');
    expect(
      screen.getByRole('link', { name: staffCopy.hqUi.done.backToDashboard }).getAttribute('href'),
    ).toBe('/admin');
    fireEvent.click(screen.getByRole('button', { name: staffCopy.hqUi.done.onboardAnother }));
    expect(another).toHaveBeenCalled();
  });
});

describe('the Users tab (was Super Admin)', () => {
  it('is called Users, and the old address ?tab=superAdmin opens it and becomes ?tab=users', () => {
    window.history.replaceState(null, '', '/admin/hospitals/h1?tab=superAdmin');
    page(ALL_PERMISSIONS, 'superAdmin');
    expect(screen.getByRole('tab', { name: 'Users' }).getAttribute('aria-selected')).toBe('true');
    expect(window.location.search).toBe('?tab=users');
    expect(screen.queryByRole('tab', { name: 'Super Admin' })).toBeNull();
  });

  it('lists the Super Admin in a table with a role badge and the reset action only with the tick', () => {
    const admins = [
      {
        id: 'u1',
        email: 'sa@example.test',
        displayName: 'Ramesh',
        role: 'SUPER_ADMIN' as const,
        isActive: true,
        lastLoginAt: null,
      },
      {
        id: 'u2',
        email: 'admin@example.test',
        displayName: 'Meena',
        role: 'ADMIN' as const,
        isActive: true,
        lastLoginAt: '2026-12-10T09:30:00.000Z',
      },
    ];
    const render1 = (perms: string[]) =>
      render(
        <HqHospital
          hospital={hospital}
          overview={overview(perms)}
          counts={null}
          library={null}
          active={null}
          superAdmins={admins}
          initialTab="users"
        />,
      );
    const first = render1(ALL_PERMISSIONS);
    expect(screen.getByRole('table')).toBeTruthy();
    expect(screen.getByText(staffCopy.hqUi.users.roleSuperAdmin)).toBeTruthy();
    // the Admin is listed as well (name, login, role, status, last sign-in) but has no password button
    expect(screen.getByText('Meena')).toBeTruthy();
    expect(screen.getByText('admin@example.test')).toBeTruthy();
    expect(screen.getByText(staffCopy.hqUi.users.roleAdmin)).toBeTruthy();
    expect(screen.getAllByRole('button', { name: hq.superAdminReset })).toHaveLength(1);
    expect(screen.queryByText(hq.superAdminNone)).toBeNull();
    first.unmount();
    render1(['hq.hospitals.view']);
    expect(screen.getByText('sa@example.test')).toBeTruthy();
    expect(screen.queryByRole('button', { name: hq.superAdminReset })).toBeNull();
  });
});
