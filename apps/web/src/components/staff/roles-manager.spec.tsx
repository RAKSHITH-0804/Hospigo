import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { CodeFormatCard } from '@/components/staff/code-format-card';
import { RolesManager } from '@/components/staff/roles-manager';
import { staffCopy } from '@/config/staff-copy';
import { rolePermissionCopy as words } from '@/config/staff-copy/role-permissions';
import type {
  CatalogPermission,
  RoleTemplate,
  RoleView,
  RolesListResponse,
  StaffCodeFormat,
} from '@/lib/staff/types';

const createMock = jest.fn();
const updateMock = jest.fn();
const actionMock = jest.fn();
const formatMock = jest.fn();
jest.mock('@/lib/staff/client', () => ({
  createRole: (...args: unknown[]) => createMock(...args),
  updateRole: (...args: unknown[]) => updateMock(...args),
  roleAction: (...args: unknown[]) => actionMock(...args),
  saveCodeFormat: (...args: unknown[]) => formatMock(...args),
}));

const copy = staffCopy.staffAdmin.roles;
const named = (code: string) => words.words[code]!.label;
const VIEW_VISITS = named('opd.visits.read');
const VIEW_PATIENTS = named('patients.registry.read');
const REGISTER = named('patients.registry.write');
const sectionCount = (n: number, total: number) =>
  words.sectionCount.replace('{n}', String(n)).replace('{total}', String(total));
const role = (over: Partial<RoleView> = {}): RoleView => ({
  id: 'r1',
  code: 'LAB',
  name: 'Lab clerk',
  description: 'Sees patients',
  isSystem: false,
  isActive: true,
  permissionCodes: ['patients.registry.read'],
  assignedCount: 0,
  ...over,
});
const system = role({
  id: 'rs',
  code: 'SUPER_ADMIN',
  name: 'Super admin',
  isSystem: true,
  assignedCount: 1,
  permissionCodes: ['user.read', 'user.write'],
});
const list = (items: RoleView[], canWrite = true): RolesListResponse => ({ items, canWrite });
const catalog: CatalogPermission[] = [
  { code: 'opd.visits.read', description: 'View visits', group: 'opd' },
  { code: 'patients.registry.read', description: 'View patients', group: 'patients' },
  { code: 'patients.registry.write', description: 'Register patients', group: 'patients' },
  { code: 'zzz.thing', description: 'Unknown group thing', group: 'zzz' },
];
const templates: RoleTemplate[] = [
  {
    key: 'NURSE',
    name: 'Nurse',
    description: 'Records vitals',
    permissionCodes: ['opd.visits.read', 'patients.registry.read'],
  },
];
const renderRoles = (items: RoleView[] = [system, role()], canWrite = true) =>
  render(
    <RolesManager
      initial={list(items, canWrite)}
      catalog={catalog}
      templates={templates}
      initialErrorCode={null}
    />,
  );
const refused = (over: Record<string, unknown>) => ({
  ok: false,
  status: 400,
  code: 'SETTINGS_INVALID',
  ...over,
});

beforeEach(() => {
  createMock.mockReset();
  updateMock.mockReset();
  actionMock.mockReset();
  formatMock.mockReset();
});

describe('RolesManager', () => {
  it('lists the roles with power counts and who holds them; the ready-made ones are fixed', () => {
    renderRoles();
    const sys = screen.getByText('Super admin').closest('tr') as HTMLTableRowElement;
    expect(within(sys).getByText(copy.readyMade)).toBeTruthy();
    expect(within(sys).getByText(copy.fixedNote)).toBeTruthy();
    expect(within(sys).queryByRole('button')).toBeNull();
    expect(sys.cells[2]!.textContent).toBe('2');
    expect(sys.cells[3]!.textContent).toBe('1');
    const mine = screen.getByText('Lab clerk').closest('tr') as HTMLTableRowElement;
    expect(mine.cells[2]!.textContent).toBe('1');
    expect(mine.cells[3]!.textContent).toBe('0');
    expect(within(mine).getByRole('button', { name: `Lab clerk: ${copy.edit}` })).toBeTruthy();
  });

  it('a person who may not change roles sees them without any button', () => {
    renderRoles(undefined, false);
    expect(screen.getByText(copy.readOnly)).toBeTruthy();
    expect(screen.queryByRole('button', { name: copy.add })).toBeNull();
    expect(screen.queryByRole('button', { name: new RegExp(copy.edit) })).toBeNull();
  });

  it('shows an error instead of a blank page when the roles could not be read', () => {
    render(
      <RolesManager initial={null} catalog={null} templates={[]} initialErrorCode="FORBIDDEN" />,
    );
    expect(screen.getByRole('alert').textContent).toBe(staffCopy.errors.forbidden);
  });

  it('Add role: the powers are grouped by area with the plain descriptions', () => {
    renderRoles();
    fireEvent.click(screen.getByRole('button', { name: copy.add }));
    expect(screen.getByText(copy.groupNames.opd!)).toBeTruthy();
    expect(screen.getByText(copy.groupNames.patients!)).toBeTruthy();
    expect(screen.getByText('zzz')).toBeTruthy(); // an area without a name shows as it is
    expect(screen.getByLabelText(VIEW_PATIENTS)).toBeTruthy();
    expect(screen.getByText('0 ticked')).toBeTruthy();
  });

  it('a ready-made role fills the powers and the empty name; the person can still change them', () => {
    renderRoles();
    fireEvent.click(screen.getByRole('button', { name: copy.add }));
    fireEvent.change(screen.getByLabelText(copy.form.template), { target: { value: 'NURSE' } });
    expect((screen.getByLabelText(copy.form.name) as HTMLInputElement).value).toBe('Nurse');
    expect((screen.getByLabelText(VIEW_VISITS) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText(REGISTER) as HTMLInputElement).checked).toBe(false);
    expect(screen.getByText('2 ticked')).toBeTruthy();
    fireEvent.click(screen.getByLabelText(REGISTER));
    expect(screen.getByText('3 ticked')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe(
      copy.form.templateApplied.replace('{name}', 'Nurse'),
    );
  });

  it('a name already typed is not replaced by the template', () => {
    renderRoles();
    fireEvent.click(screen.getByRole('button', { name: copy.add }));
    fireEvent.change(screen.getByLabelText(copy.form.name), { target: { value: 'My own name' } });
    fireEvent.change(screen.getByLabelText(copy.form.template), { target: { value: 'NURSE' } });
    expect((screen.getByLabelText(copy.form.name) as HTMLInputElement).value).toBe('My own name');
  });

  it('needs at least one power before anything is sent', () => {
    renderRoles();
    fireEvent.click(screen.getByRole('button', { name: copy.add }));
    fireEvent.change(screen.getByLabelText(copy.form.name), { target: { value: 'Empty' } });
    fireEvent.click(screen.getByRole('button', { name: copy.form.save }));
    expect(screen.getByRole('alert').textContent).toBe(copy.form.powersNone);
    expect(createMock).not.toHaveBeenCalled();
  });

  it('saves a new role with the ticked codes and shows it in the list', async () => {
    createMock.mockResolvedValue({
      ok: true,
      data: role({ id: 'r9', name: 'Fresh role', permissionCodes: ['opd.visits.read'] }),
    });
    renderRoles();
    fireEvent.click(screen.getByRole('button', { name: copy.add }));
    fireEvent.change(screen.getByLabelText(copy.form.name), { target: { value: 'Fresh role' } });
    fireEvent.click(screen.getByLabelText(VIEW_VISITS));
    fireEvent.click(screen.getByRole('button', { name: copy.form.save }));
    await waitFor(() => expect(createMock).toHaveBeenCalled());
    expect(createMock).toHaveBeenCalledWith({
      name: 'Fresh role',
      description: '',
      permissionCodes: ['opd.visits.read'],
    });
    await waitFor(() => expect(screen.getByText('Fresh role')).toBeTruthy());
    expect(screen.getByRole('status').textContent).toBe(copy.form.created);
  });

  it('Edit starts from the current powers and saves the change', async () => {
    updateMock.mockResolvedValue({
      ok: true,
      data: role({
        name: 'Lab clerk 2',
        permissionCodes: ['patients.registry.read', 'opd.visits.read'],
      }),
    });
    renderRoles();
    fireEvent.click(screen.getByRole('button', { name: `Lab clerk: ${copy.edit}` }));
    expect((screen.getByLabelText(VIEW_PATIENTS) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText(VIEW_VISITS) as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByLabelText(VIEW_VISITS));
    fireEvent.change(screen.getByLabelText(copy.form.name), { target: { value: 'Lab clerk 2' } });
    fireEvent.click(screen.getByRole('button', { name: copy.form.save }));
    await waitFor(() => expect(updateMock).toHaveBeenCalled());
    expect(updateMock.mock.calls[0]![0]).toBe('r1');
    expect(new Set(updateMock.mock.calls[0]![1].permissionCodes)).toEqual(
      new Set(['patients.registry.read', 'opd.visits.read']),
    );
    await waitFor(() => expect(screen.getByText('Lab clerk 2')).toBeTruthy());
  });

  it('names the problem when the API refuses (a name already used)', async () => {
    createMock.mockResolvedValue(refused({ field: 'name', reason: 'DUPLICATE' }));
    renderRoles();
    fireEvent.click(screen.getByRole('button', { name: copy.add }));
    fireEvent.change(screen.getByLabelText(copy.form.name), { target: { value: 'Lab clerk' } });
    fireEvent.click(screen.getByLabelText(VIEW_VISITS));
    fireEvent.click(screen.getByRole('button', { name: copy.form.save }));
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    expect(screen.getByRole('alert').textContent).toContain(
      staffCopy.settings.settingsErrors.reasons.DUPLICATE,
    );
  });

  it('Add and Edit open in a pop-up; Cancel and Close hide it; a refusal shows inside it', async () => {
    createMock.mockResolvedValue(refused({ field: 'name', reason: 'DUPLICATE' }));
    renderRoles();
    fireEvent.click(screen.getByRole('button', { name: copy.add }));
    const dialog = screen.getByRole('dialog', { name: copy.form.addTitle });
    fireEvent.click(within(dialog).getByRole('button', { name: copy.form.cancel }));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: copy.add }));
    fireEvent.change(screen.getByLabelText(copy.form.name), { target: { value: 'Lab clerk' } });
    fireEvent.click(screen.getByLabelText(VIEW_VISITS));
    fireEvent.click(screen.getByRole('button', { name: copy.form.save }));
    const inside = await within(screen.getByRole('dialog')).findByRole('alert');
    expect(inside.textContent).toContain(staffCopy.settings.settingsErrors.reasons.DUPLICATE);
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: staffCopy.modal.close }),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: `Lab clerk: ${copy.edit}` }));
    expect(
      screen.getByRole('dialog', { name: copy.form.editTitle.replace('{name}', 'Lab clerk') }),
    ).toBeTruthy();
  });

  it('a role that people hold says beside its button why it cannot be deactivated', () => {
    renderRoles([
      role({ id: 'r2', name: 'In use', assignedCount: 3 }),
      role({ id: 'r3', name: 'One holder', assignedCount: 1 }),
    ]);
    expect(screen.getByText(words.heldByMany.replace('{n}', '3'))).toBeTruthy();
    expect(screen.getByText(words.heldByOne)).toBeTruthy();
  });

  it('Switch off only for a role nobody holds; for a role in use the button is disabled', () => {
    renderRoles([role(), role({ id: 'r2', name: 'In use', assignedCount: 3 })]);
    expect(
      screen.getByRole('button', { name: `Lab clerk: ${copy.actions.switchOff}` }),
    ).toBeTruthy();
    const held = screen.getByRole('button', { name: `In use: ${copy.actions.switchOff}` });
    expect((held as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(held);
    expect(actionMock).not.toHaveBeenCalled();
  });

  it('Switch off and Switch on call the API and show the new state', async () => {
    actionMock.mockResolvedValueOnce({ ok: true, data: role({ isActive: false }) });
    renderRoles([role()]);
    fireEvent.click(screen.getByRole('button', { name: `Lab clerk: ${copy.actions.switchOff}` }));
    await waitFor(() => expect(actionMock).toHaveBeenCalledWith('r1', 'deactivate'));
    await waitFor(() => expect(screen.getByText(copy.switchedOff)).toBeTruthy());
    actionMock.mockResolvedValueOnce({ ok: true, data: role({ isActive: true }) });
    fireEvent.click(screen.getByRole('button', { name: `Lab clerk: ${copy.actions.switchOn}` }));
    await waitFor(() => expect(actionMock).toHaveBeenCalledWith('r1', 'reactivate'));
    await waitFor(() => expect(screen.queryByText(copy.switchedOff)).toBeNull());
  });

  it('says why a role cannot be switched off when the API refuses', async () => {
    actionMock.mockResolvedValue({
      ok: false,
      status: 409,
      code: 'STAFF_CONFLICT',
      reason: 'ROLE_IN_USE',
    });
    renderRoles([role()]);
    fireEvent.click(screen.getByRole('button', { name: `Lab clerk: ${copy.actions.switchOff}` }));
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe(
        staffCopy.staffAdmin.errors.conflicts.ROLE_IN_USE,
      ),
    );
  });
});

describe('Role window: sections, search and footer', () => {
  const openAdd = () => {
    renderRoles();
    fireEvent.click(screen.getByRole('button', { name: copy.add }));
  };
  const section = (group: string) =>
    screen.getByRole('button', { name: new RegExp(`^${copy.groupNames[group]}(?!:)`) });
  const ticked = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).checked;

  it('only the first section is open; a header opens and closes its own', () => {
    openAdd();
    expect(section('opd').getAttribute('aria-expanded')).toBe('true');
    expect(section('patients').getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(section('patients'));
    expect(section('patients').getAttribute('aria-expanded')).toBe('true');
    expect(section('opd').getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(section('opd'));
    expect(section('opd').getAttribute('aria-expanded')).toBe('false');
  });

  it('Select all and Clear act on one section and its count follows', () => {
    openAdd();
    const name = copy.groupNames.patients;
    fireEvent.click(screen.getByRole('button', { name: `${name}: ${words.selectAll}` }));
    expect(ticked(VIEW_PATIENTS)).toBe(true);
    expect(ticked(REGISTER)).toBe(true);
    expect(ticked(VIEW_VISITS)).toBe(false);
    expect(section('patients').textContent).toContain(sectionCount(2, 2));
    expect(screen.getByText('2 ticked')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: `${name}: ${words.clear}` }));
    expect(screen.getByText('0 ticked')).toBeTruthy();
  });

  it('Select all leaves a box the person may not tick', () => {
    render(
      <RolesManager
        initial={{ items: [], canWrite: true, canMakeAdminRoles: false }}
        catalog={[{ code: 'user.write', description: 'Write users', group: 'user' }]}
        templates={[]}
        initialErrorCode={null}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: copy.add }));
    fireEvent.click(
      screen.getByRole('button', { name: `${copy.groupNames.user}: ${words.selectAll}` }),
    );
    expect(screen.getByText('0 ticked')).toBeTruthy();
  });

  it('search shows only the matching permissions, or says there are none', () => {
    openAdd();
    fireEvent.change(screen.getByLabelText(words.search), { target: { value: 'register' } });
    expect(screen.getByLabelText(REGISTER)).toBeTruthy();
    expect(screen.queryByLabelText(VIEW_VISITS)).toBeNull();
    expect(section('patients').getAttribute('aria-expanded')).toBe('true');
    fireEvent.change(screen.getByLabelText(words.search), { target: { value: 'qqqq' } });
    expect(screen.getByText(words.noMatch)).toBeTruthy();
  });

  it('an unknown code keeps the catalogue description', () => {
    openAdd();
    expect(screen.getByLabelText('Unknown group thing')).toBeTruthy();
  });
});

describe('CodeFormatCard', () => {
  const format: StaffCodeFormat = {
    prefix: 'STF',
    minWidth: 3,
    next: 'STF002',
    limits: { prefixMax: 6, minWidthMin: 1, minWidthMax: 8 },
  };
  const cc = staffCopy.staffAdmin.codeFormat;

  it('shows the next code and, for a hospital-wide Admin, the form', () => {
    render(<CodeFormatCard initial={format} initialErrorCode={null} canWrite />);
    expect(screen.getByText('STF002')).toBeTruthy();
    expect((screen.getByLabelText(new RegExp(cc.prefix)) as HTMLInputElement).value).toBe('STF');
    expect(screen.getByRole('button', { name: cc.save })).toBeTruthy();
  });

  it('others see the format but no form', () => {
    render(<CodeFormatCard initial={format} initialErrorCode={null} canWrite={false} />);
    expect(screen.getByText('STF002')).toBeTruthy();
    expect(screen.queryByRole('button', { name: cc.save })).toBeNull();
  });

  it('saves the typed prefix and digits and shows the new next code', async () => {
    formatMock.mockResolvedValue({
      ok: true,
      data: { ...format, prefix: 'EMP', minWidth: 4, next: 'EMP0002' },
    });
    render(<CodeFormatCard initial={format} initialErrorCode={null} canWrite />);
    fireEvent.change(screen.getByLabelText(new RegExp(cc.prefix)), { target: { value: 'EMP' } });
    fireEvent.change(screen.getByLabelText(new RegExp(cc.minWidth)), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: cc.save }));
    await waitFor(() => expect(formatMock).toHaveBeenCalledWith({ prefix: 'EMP', minWidth: 4 }));
    await waitFor(() => expect(screen.getByText('EMP0002')).toBeTruthy());
    expect(screen.getByRole('status').textContent).toBe(cc.saved);
  });

  it('shows the refusal and keeps the old format', async () => {
    formatMock.mockResolvedValue(refused({ field: 'prefix', reason: 'INVALID' }));
    render(<CodeFormatCard initial={format} initialErrorCode={null} canWrite />);
    fireEvent.change(screen.getByLabelText(new RegExp(cc.prefix)), { target: { value: '!!' } });
    fireEvent.click(screen.getByRole('button', { name: cc.save }));
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    expect(screen.getByText('STF002')).toBeTruthy();
  });

  it('shows a calm error when the format could not be read', () => {
    render(<CodeFormatCard initial={null} initialErrorCode="UNAVAILABLE" canWrite />);
    expect(screen.getByRole('alert').textContent).toBe(staffCopy.errors.unreachable);
  });
});

describe('roles that manage staff or roles', () => {
  const powers: CatalogPermission[] = [
    ...catalog,
    { code: 'user.write', description: 'Manage staff', group: 'user' },
  ];
  const open = (items: RoleView[], canMakeAdminRoles: boolean) =>
    render(
      <RolesManager
        initial={{ items, canWrite: true, canMakeAdminRoles }}
        catalog={powers}
        templates={templates}
        initialErrorCode={null}
      />,
    );
  const box = () =>
    // its section is not the first, so it starts closed
    screen.getByRole('checkbox', {
      name: /Add and change staff/,
      hidden: true,
    }) as HTMLInputElement;

  it('a locked role has no buttons and says why', () => {
    open(
      [
        role({
          name: 'Desk lead',
          permissionCodes: ['user.write'],
          locked: true,
          assignedCount: 1,
        }),
      ],
      false,
    );
    expect(screen.getByText(copy.lockedNote)).toBeTruthy();
    expect(screen.queryByRole('button', { name: `Desk lead: ${copy.edit}` })).toBeNull();
    expect(
      screen.queryByRole('button', { name: `Desk lead: ${copy.actions.switchOff}` }),
    ).toBeNull();
    expect(screen.queryByText(words.heldByOne)).toBeNull();
  });

  it('the Admin power cannot be ticked by anyone but the Super Admin', () => {
    open([role({ locked: false })], false);
    fireEvent.click(screen.getByRole('button', { name: `Lab clerk: ${copy.edit}` }));
    expect(box().disabled).toBe(true);
    expect(screen.getByText(`(${copy.adminOnly})`)).toBeTruthy();
  });

  it('the Super Admin is warned before a held role turns its people into Admins', () => {
    open([role({ assignedCount: 2, locked: false })], true);
    fireEvent.click(screen.getByRole('button', { name: `Lab clerk: ${copy.edit}` }));
    expect(box().disabled).toBe(false);
    expect(screen.queryByText(copy.form.becomesAdmin)).toBeNull();
    fireEvent.click(box());
    expect(screen.getByText(copy.form.becomesAdmin)).toBeTruthy();
  });
});
