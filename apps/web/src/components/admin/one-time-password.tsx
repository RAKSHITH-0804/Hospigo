import { Alert } from '@/components/ui/alert';
import { SecretField } from '@/components/ui/secret-field';
import { staffCopy } from '@/config/staff-copy';
import { fill } from '@/lib/opd/clinical-format';

/**
 * A one-time password after HQ made or reset a login. It lives only in the props (memory): masked
 * until Show, never in storage, the address or the console, and gone when the parent clears it.
 */
export function OneTimePassword({ email, password }: { email: string; password: string }) {
  return (
    <Alert tone="success" title={fill(staffCopy.hqUi.secret.forEmail, { email })}>
      <div className="flex flex-col gap-[var(--sp-2)]">
        <span>{staffCopy.hqUi.secret.hint}</span>
        <SecretField label={staffCopy.hqUi.done.tempPassword} value={password} />
      </div>
    </Alert>
  );
}
