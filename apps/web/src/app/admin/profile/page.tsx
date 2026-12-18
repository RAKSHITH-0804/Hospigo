import type { Metadata } from 'next';
import { PhotoBlock } from '@/components/account/photo-block';
import { SettingBlock } from '@/components/settings/setting-block';
import { PageHeader } from '@/components/ui/page-header';
import { staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';
import { formatRoleLabel } from '@/config/staff-copy';

const copy = staffCopy.account;
const hq = staffCopy.account.hq;

export const metadata: Metadata = { title: copy.pageTitle };

/**
 * "My profile" for an HQ person: the photo, and the name, email and role as they are (read only; HQ
 * staff are managed by the HQ Admin). The photo is seen by Indigo staff only.
 */
export default async function HqProfilePage() {
  const session = await requireKind('HQ');
  return (
    <div className="section-stack content-container-inner">
      <PageHeader title={copy.title} description={hq.description} backToPrevious="/admin" />
      <div className="settings-columns">
        <PhotoBlock
          kind="HQ"
          userId={session.id}
          name={session.displayName}
          photoVersion={session.photoVersion ?? null}
        />
        <SettingBlock title={hq.detailsTitle} description={hq.detailsDescription}>
          <dl className="flex flex-col gap-[var(--space-3)]">
            <div>
              <dt className="type-small text-muted-foreground">{hq.name}</dt>
              <dd className="type-label">{session.displayName}</dd>
            </div>
            <div>
              <dt className="type-small text-muted-foreground">{hq.email}</dt>
              <dd className="type-label">{session.email}</dd>
            </div>
            <div>
              <dt className="type-small text-muted-foreground">{hq.role}</dt>
              <dd className="type-label">
                {(session.roleCodes ?? []).map((code) => formatRoleLabel(code)).join(', ')}
              </dd>
            </div>
          </dl>
        </SettingBlock>
      </div>
    </div>
  );
}
