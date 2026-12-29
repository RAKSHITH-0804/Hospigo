'use client';

import { useRef, useState } from 'react';
import { CardHeading } from '@/components/settings/page-title';
import { ErrorState } from '@/components/states/error-state';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { staffCopy } from '@/config/staff-copy';
import { errorMessageFor } from '@/lib/patients/client';
import { fill } from '@/lib/opd/clinical-format';
import { loadRadiologySettings, saveRadiologySettings } from '@/lib/radiology/client';
import type { RadiologySettings } from '@/lib/radiology/types';

const copy = staffCopy.radiology.options;

/**
 * Settings, Radiology, Report sending: the one switch "Send reports automatically" (on by default). When it is on, the patient
 * is told on WhatsApp as soon as a report is uploaded or typed and saved; when it is off, staff press Send after the check.
 * The API decides who may change it (radiology.settings.write).
 */
export function ReportSendingScreen({
  initial,
  initialErrorCode,
}: {
  initial: RadiologySettings | null;
  initialErrorCode: string | null;
}) {
  const [settings, setSettings] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(
    initial ? null : initialErrorCode ? errorMessageFor(initialErrorCode) : copy.loadError,
  );
  const inFlight = useRef(false);

  async function reload() {
    const result = await loadRadiologySettings();
    if (result.ok) {
      setSettings(result.data);
      setError(null);
    } else {
      setError(errorMessageFor(result.code));
    }
  }

  async function change(next: boolean) {
    if (inFlight.current || !settings) {
      return;
    }
    inFlight.current = true;
    setSaving(true);
    setFlash(null);
    setError(null);
    const result = await saveRadiologySettings({ autoSend: next });
    inFlight.current = false;
    setSaving(false);
    if (result.ok) {
      setSettings(result.data);
      setFlash(copy.saved);
    } else {
      setError(copy.saveError);
    }
  }

  if (!settings) {
    return <ErrorState message={error ?? copy.loadError} onRetry={() => void reload()} />;
  }
  return (
    <div className="section-stack rad-settings">
      <CardHeading className="ui-panel-title">
        {staffCopy.settings.pageHeadings.radiologyOptions ?? ''}
      </CardHeading>
      <p className="type-label text-muted-foreground">{copy.description}</p>
      <div className="section-stack">
        <div className="flex flex-wrap items-center gap-[var(--space-3)]">
          <Switch
            checked={settings.autoSend}
            disabled={saving}
            label={copy.autoSendLabel}
            onChange={(next) => void change(next)}
          />
          <span className="type-label-strong">{saving ? copy.saving : copy.autoSendLabel}</span>
        </div>
        <p className="type-small text-muted-foreground">{copy.autoSendHint}</p>
      </div>
      <div className="section-stack">
        <p className="type-label-strong">{copy.whatsapp.label}</p>
        <p className="type-label text-muted-foreground">
          {settings.whatsapp.state === 'NOT_SET_UP'
            ? copy.whatsapp.notSetUp
            : fill(settings.whatsapp.state === 'ON' ? copy.whatsapp.on : copy.whatsapp.off, {
                digits: settings.whatsapp.endsWith ?? '',
              })}
        </p>
      </div>
      {flash ? (
        <p role="status" className="type-label text-foreground">
          {flash}
        </p>
      ) : null}
      {error ? (
        <Alert tone="danger">
          {error}{' '}
          <Button type="button" variant="outline" size="sm" onClick={() => void reload()}>
            {copy.retry}
          </Button>
        </Alert>
      ) : null}
    </div>
  );
}
