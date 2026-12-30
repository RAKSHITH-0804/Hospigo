import type { Metadata } from 'next';
import { PhotoBlock } from '@/components/account/photo-block';
import { PageHeader } from '@/components/ui/page-header';
import { formatRoleLabel, staffCopy } from '@/config/staff-copy';
import { requireKind } from '@/lib/auth/guards';

const copy = staffCopy.account;
const hq = staffCopy.account.hq;

export const metadata: Metadata = { title: copy.pageTitle };

/**
 * "My profile" for an HQ person: the photo, and the name, email and role as they are (read only; HQ
 * staff are managed by the HQ Admin). The photo is seen by Indigo staff only.
 */
export default async function HqProfilePage() {
  const session = await requireKind('HQ');
  const roles = (session.roleCodes ?? []).map((code) => formatRoleLabel(code)).join(', ');
  return (
    <div className="section-stack content-container-inner">
      <PageHeader title={copy.title} description={hq.description} backToPrevious="/admin" />
      <PhotoBlock
        kind="HQ"
        userId={session.id}
        name={session.displayName}
        photoVersion={session.photoVersion ?? null}
        subtitle={roles}
      >
        <dl className="profile-meta" aria-label={hq.detailsTitle}>
          <div>
            <dt className="type-small text-muted-foreground">{hq.email}</dt>
            <dd className="type-label-strong">{session.email}</dd>
          </div>
          <div>
            <dt className="type-small text-muted-foreground">{hq.role}</dt>
            <dd className="type-label-strong">{roles}</dd>
          </div>
        </dl>
      </PhotoBlock>
    </div>
  );
}
