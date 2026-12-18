import type { TenantTx } from '../../database/tenant-db';
import { temporaryPassword } from '../../common/temporary-password';
import type { PasswordService } from '../auth/password.service';
import { ensureDoctorProfile } from '../staff/doctor-profile';
import type { StaffCodeService } from '../staff/staff-code.service';
import { DOCTOR_PERMISSION_CODE } from '../staff/staff.config';
import type { StaffCredential } from './staff-credentials.vault';

/** One row of the staff list, checked. */
export type StaffData = {
  kind: 'STAFF';
  email: string;
  name: string;
  phone: string | null;
  roleId: string;
  roleCode: string;
  roleName: string;
  isDoctor: boolean;
  branchIds: string[];
};

/**
 * The roles an upload may NEVER give: the Super Admin and the Admin, the hidden Indigo roles, and any role that can
 * create people or roles (it would be an administrator under another name). Everything else can be given.
 */
export const STAFF_IMPORT_REFUSED_ROLE_CODES: readonly string[] = [
  'SUPER_ADMIN',
  'BRANCH_ADMIN',
  'TENANT_ADMIN',
  'INDIGO_EMPLOYEE',
];
export const STAFF_IMPORT_REFUSED_PERMISSIONS: readonly string[] = ['user.write', 'role.write'];
/** Passwords are hashed inside the one transaction of the post: a short list keeps it short. */
export const STAFF_IMPORT_MAX_ROWS = 200;

export type StaffRoleInfo = {
  id: string;
  code: string;
  name: string;
  isDoctor: boolean;
  /** Why the role cannot be given by an upload, or null when it can. */
  refused: boolean;
};

/** What the staff rows are checked against: the people who exist (by email) and the roles (by code and by name). */
export async function loadStaffContext(
  tx: TenantTx,
  tenantId: string,
): Promise<{ emails: Set<string>; roles: Map<string, StaffRoleInfo> }> {
  const users = await tx.user.findMany({ where: { tenantId }, select: { email: true } });
  const roles = await tx.role.findMany({
    where: { tenantId, isActive: true },
    select: {
      id: true,
      code: true,
      name: true,
      permissions: {
        where: { isActive: true },
        select: { permission: { select: { code: true } } },
      },
    },
  });
  const map = new Map<string, StaffRoleInfo>();
  const nameCount = new Map<string, number>();
  for (const role of roles) {
    nameCount.set(role.name.toLowerCase(), (nameCount.get(role.name.toLowerCase()) ?? 0) + 1);
  }
  const infos = roles.map((role): [typeof role, StaffRoleInfo] => {
    const codes = role.permissions.map((p) => p.permission.code);
    return [
      role,
      {
        id: role.id,
        code: role.code,
        name: role.name,
        isDoctor: codes.includes(DOCTOR_PERMISSION_CODE),
        refused:
          STAFF_IMPORT_REFUSED_ROLE_CODES.includes(role.code) ||
          codes.some((c) => STAFF_IMPORT_REFUSED_PERMISSIONS.includes(c)),
      },
    ];
  });
  // a role is found by its code; by its name only when the name belongs to one role and is nobody's code
  for (const [role, info] of infos) {
    map.set(role.code.toLowerCase(), info);
  }
  for (const [role, info] of infos) {
    const byName = role.name.toLowerCase();
    if (nameCount.get(byName) === 1 && !map.has(byName)) {
      map.set(byName, info);
    }
  }
  return { emails: new Set(users.map((u) => u.email.toLowerCase())), roles: map };
}

export type StaffSaveDeps = {
  passwords: PasswordService;
  codes: StaffCodeService;
  credentials: StaffCredential[];
};

/**
 * Creates one person (create-only: an email that already exists is left alone). A server-made one-time password is
 * hashed into the user row; the clear text goes only to `deps.credentials` (memory), never to the database, a log or an email.
 */
export async function saveStaffRow(
  tx: TenantTx,
  tenantId: string,
  data: StaffData,
  deps: StaffSaveDeps,
): Promise<{ action: 'CREATE' | 'NONE'; entityId: string }> {
  const existing = await tx.user.findFirst({ where: { tenantId, email: data.email } });
  if (existing) {
    return { action: 'NONE', entityId: existing.id };
  }
  const code = await deps.codes.next(tx, tenantId);
  const password = temporaryPassword();
  const user = await tx.user.create({
    data: {
      tenantId,
      code,
      email: data.email,
      displayName: data.name,
      phone: data.phone,
      passwordHash: await deps.passwords.hashTrusted(password),
      mustChangePassword: true,
    },
  });
  await tx.userBranch.createMany({
    data: data.branchIds.map((branchId) => ({ tenantId, userId: user.id, branchId })),
  });
  const assignment = await tx.roleAssignment.create({
    data: { tenantId, userId: user.id, roleId: data.roleId, scopeType: 'BRANCH' },
  });
  await tx.roleAssignmentBranch.createMany({
    data: data.branchIds.map((branchId) => ({ tenantId, assignmentId: assignment.id, branchId })),
  });
  if (data.isDoctor) {
    await ensureDoctorProfile(tx, tenantId, user.id);
  }
  // the line says that a person was made and with which role; no name, no email, never the password
  await tx.auditLog.create({
    data: {
      tenantId,
      action: 'STAFF_CREATE',
      entityType: 'users',
      entityId: user.id,
      metadata: { roles: [data.roleCode], branches: data.branchIds.length, via: 'IMPORT' },
    },
  });
  deps.credentials.push({
    name: data.name,
    email: data.email,
    staffCode: code,
    role: data.roleName,
    password,
  });
  return { action: 'CREATE', entityId: user.id };
}
