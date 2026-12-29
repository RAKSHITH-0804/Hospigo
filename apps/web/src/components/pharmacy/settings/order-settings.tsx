'use client';

import { CardHeading } from '@/components/settings/page-title';
import { useEffect, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { InputField } from '@/components/ui/field';
import { CheckField, FormActions, FormGrid } from '@/components/ui/form-blocks';
import { staffCopy } from '@/config/staff-copy';
import { getOrderSettings, saveOrderSettings } from '@/lib/pharmacy/po-client';
import { poErrorMessage } from '@/lib/pharmacy/po-errors';
import type { PoSettings } from '@/lib/pharmacy/po-types';

const s = staffCopy.pharmacy.orders.settings;

/** Purchase order settings (Settings > Pharmacy > Purchase orders): the approval switch and the order number format. */
export function OrderSettings() {
  const [settings, setSettings] = useState<PoSettings | null>(null);
  const [approval, setApproval] = useState(false);
  const [format, setFormat] = useState('');
  const [flash, setFlash] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  useEffect(() => {
    void getOrderSettings().then((r) => {
      if (r.ok) {
        setSettings(r.data);
        setApproval(r.data.poRequiresApproval);
        setFormat(r.data.poNumberFormat);
      }
    });
  }, []);

  async function onSave() {
    const result = await saveOrderSettings({
      poRequiresApproval: approval,
      poNumberFormat: format.trim(),
    });
    if (!result.ok) {
      setFlash({
        tone: 'danger',
        text: result.code === 'PHARMACY_INVALID' ? s.invalid : poErrorMessage(result),
      });
      return;
    }
    setSettings(result.data);
    setFlash({ tone: 'success', text: s.saved });
  }

  if (!settings) return null;
  return (
    <section className="form-card ph-order-settings" aria-label={s.title}>
      <CardHeading className="type-section-title">{s.title}</CardHeading>
      <CheckField label={s.approval} help={s.approvalHint}>
        <input
          type="checkbox"
          aria-label={s.approval}
          checked={approval}
          onChange={(event) => setApproval(event.target.checked)}
        />
      </CheckField>
      <FormGrid>
        <InputField
          label={s.format}
          hint={s.formatHint}
          value={format}
          maxLength={40}
          onChange={(event) => setFormat(event.target.value)}
        />
      </FormGrid>
      <FormActions footer>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setApproval(settings.poRequiresApproval);
            setFormat(settings.poNumberFormat);
            setFlash(null);
          }}
        >
          {staffCopy.kit.cancel}
        </Button>
        <Button type="button" onClick={() => void onSave()}>
          {s.save}
        </Button>
      </FormActions>
      {flash ? <Alert tone={flash.tone}>{flash.text}</Alert> : null}
    </section>
  );
}
