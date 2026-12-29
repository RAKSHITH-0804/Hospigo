import { EmptyState } from '@/components/states/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { Panel } from '@/components/ui/panel';
import { sessionConfig } from '@/config/session';
import { requirePatient } from '@/lib/auth/guards';
import { PublicFrame } from '@/components/shell/public-frame';
import { PatientSignOutButton } from './patient-sign-out-button';

export default async function PatientHomePage() {
  const session = await requirePatient();
  const profiles = Array.isArray(session.linkedProfiles) ? session.linkedProfiles : [];

  return (
    <PublicFrame>
      <main className="portal-page">
        <PageHeader
          title={sessionConfig.patientWelcomeText}
          description={session.phone}
          icon="profile"
          actions={<PatientSignOutButton />}
        />

        <Panel title={sessionConfig.patientLinkedProfilesHeading}>
          {profiles.length === 0 ? (
            <EmptyState
              compact
              title={sessionConfig.patientEmptyProfilesTitle}
              description={sessionConfig.patientEmptyProfilesDescription}
            />
          ) : (
            <ul className="stack-tight">
              {profiles.map((profile, index) => {
                const label =
                  typeof profile === 'object' &&
                  profile !== null &&
                  typeof (profile as { name?: unknown }).name === 'string'
                    ? (profile as { name: string }).name
                    : sessionConfig.patientProfileFallbackLabel.replace('{n}', String(index + 1));
                return (
                  <li key={index} className="type-label">
                    {label}
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </main>
    </PublicFrame>
  );
}
