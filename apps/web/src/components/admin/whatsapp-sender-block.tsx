'use client';

import { useEffect, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { InputField } from '@/components/ui/field';
import { Switch } from '@/components/ui/switch';
import { staffCopy } from '@/config/staff-copy';
import {
  clearWhatsappSender,
  loadWhatsappSender,
  saveWhatsappSender,
  type WhatsappSenderStatus,
} from '@/lib/indigo/library';
import { fill } from '@/lib/opd/clinical-format';

const copy = staffCopy.setup.whatsapp;

/**
 * Indigo console, hospital page: the hospital's OWN WhatsApp number for reports. Indigo types the number and the provider
 * credentials; the credentials are sent once, stored sealed by the API and never shown again (the field is always empty). The
 * hospital itself only sees whether it works. The API checks the Indigo permission on every call.
 */
export function WhatsappSenderBlock({ hospitalId }: { hospitalId: string }) {
  const [status, setStatus] = useState<WhatsappSenderStatus | null>(null);
  const [number, setNumber] = useState('');
  const [credentials, setCredentials] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let live = true;
    void loadWhatsappSender(hospitalId).then((result) => {
      if (!live) return;
      if (result.ok) {
        setStatus(result.data);
        setEnabled(result.data.state !== 'OFF');
      } else {
        setMessage({ ok: false, text: copy.loadError });
      }
    });
    return () => {
      live = false;
    };
  }, [hospitalId]);

  async function save() {
    setBusy(true);
    setMessage(null);
    const result = await saveWhatsappSender(hospitalId, {
      senderNumber: number.trim(),
      ...(credentials ? { credentials } : {}),
      enabled,
    });
    setBusy(false);
    setCredentials('');
    if (result.ok) {
      setStatus(result.data);
      setNumber('');
      setMessage({ ok: true, text: copy.saved });
    } else {
      setMessage({ ok: false, text: result.status === 503 ? copy.keyMissing : copy.saveError });
    }
  }

  async function clear() {
    setBusy(true);
    setMessage(null);
    const result = await clearWhatsappSender(hospitalId);
    setBusy(false);
    if (result.ok) {
      setStatus(result.data);
      setMessage({ ok: true, text: copy.cleared });
    } else {
      setMessage({ ok: false, text: copy.saveError });
    }
  }

  const stateText = !status
    ? ''
    : status.state === 'NOT_SET_UP'
      ? copy.stateNotSetUp
      : fill(status.state === 'ON' ? copy.stateOn : copy.stateOff, {
          digits: status.endsWith ?? '',
        });

  return (
    <div className="flex flex-col gap-[var(--space-1)]">
      <p className="type-small font-medium">{copy.heading}</p>
      <p className="type-small text-muted-foreground">{copy.hint}</p>
      {stateText ? (
        <p className="type-small" role="status">
          {stateText}
        </p>
      ) : null}
      <div className="grid gap-[var(--space-2)] sm:grid-cols-2">
        <InputField
          label={copy.numberLabel}
          hint={copy.numberHint}
          value={number}
          maxLength={20}
          autoComplete="off"
          onChange={(e) => setNumber(e.target.value)}
        />
        <InputField
          label={copy.credentialsLabel}
          hint={copy.credentialsHint}
          type="password"
          value={credentials}
          maxLength={2000}
          autoComplete="new-password"
          onChange={(e) => setCredentials(e.target.value)}
        />
      </div>
      <div className="flex flex-wrap items-center gap-[var(--space-2)]">
        <Switch checked={enabled} label={copy.enabledLabel} onChange={setEnabled} />
        <span className="type-small">{copy.enabledLabel}</span>
        <Button
          type="button"
          variant="outline"
          disabled={busy || !number.trim()}
          onClick={() => void save()}
        >
          {busy ? copy.saving : copy.save}
        </Button>
        {status && status.state !== 'NOT_SET_UP' ? (
          <Button type="button" variant="outline" disabled={busy} onClick={() => void clear()}>
            {copy.clear}
          </Button>
        ) : null}
      </div>
      {message ? <Alert tone={message.ok ? 'success' : 'danger'}>{message.text}</Alert> : null}
    </div>
  );
}
