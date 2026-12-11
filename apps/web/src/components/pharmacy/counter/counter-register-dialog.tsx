'use client';

import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { InputField } from '@/components/ui/field';
import { Modal } from '@/components/ui/modal';
import { staffCopy } from '@/config/staff-copy';
import { registerComplete } from '@/lib/pharmacy/counter-basket';
import type { RegisterEntry } from '@/lib/pharmacy/counter-types';

const copy = staffCopy.pharmacy.billing.counter.register;

/** The register details of the Schedule H1 and X lines (one block per such line), asked when the bill is made. */
export function CounterRegisterDialog({
  lines,
  initial,
  fromPrescription = false,
  onSave,
  onCancel,
}: {
  /** The lines that need the register: the key and the medicine name. */
  lines: Array<{ key: string; name: string }>;
  initial: Record<string, RegisterEntry>;
  /** the patient, doctor and date come from the prescription */
  fromPrescription?: boolean;
  onSave: (entries: Record<string, RegisterEntry>) => void;
  onCancel: () => void;
}) {
  const [entries, setEntries] = useState(initial);
  const [tried, setTried] = useState(false);
  const set = (key: string, p: Partial<RegisterEntry>) =>
    setEntries((all) => ({ ...all, [key]: { ...all[key]!, ...p } }));
  const complete = lines.every((l) => registerComplete(entries[l.key], fromPrescription));

  return (
    <Modal title={copy.title} onClose={onCancel} form>
      <form
        className="section-stack"
        data-testid="pb-register"
        onSubmit={(e) => {
          e.preventDefault();
          if (!complete) {
            setTried(true);
            return;
          }
          onSave(entries);
        }}
      >
        <p className="type-small text-muted-foreground">{copy.hint}</p>
        {lines.map((l) => {
          const r = entries[l.key]!;
          return (
            <fieldset key={l.key} className="pb-register-block">
              <legend className="type-label">{copy.forLine.replace('{name}', l.name)}</legend>
              <div className="pb-two">
                <InputField
                  label={copy.patientName}
                  value={r.patientName}
                  maxLength={120}
                  onChange={(e) => set(l.key, { patientName: e.target.value })}
                />
                <InputField
                  label={copy.patientAge}
                  inputMode="numeric"
                  value={r.patientAge}
                  maxLength={3}
                  onChange={(e) => set(l.key, { patientAge: e.target.value })}
                />
              </div>
              <InputField
                label={copy.patientAddress}
                value={r.patientAddress}
                maxLength={250}
                onChange={(e) => set(l.key, { patientAddress: e.target.value })}
              />
              <div className="pb-two">
                <InputField
                  label={copy.patientPhone}
                  inputMode="tel"
                  value={r.patientPhone}
                  maxLength={20}
                  onChange={(e) => set(l.key, { patientPhone: e.target.value })}
                />
                <InputField
                  label={copy.rxDate}
                  type="date"
                  value={r.rxDate}
                  onChange={(e) => set(l.key, { rxDate: e.target.value })}
                />
              </div>
              <div className="pb-two">
                <InputField
                  label={copy.prescriberName}
                  value={r.prescriberName}
                  maxLength={120}
                  onChange={(e) => set(l.key, { prescriberName: e.target.value })}
                />
                <InputField
                  label={copy.prescriberRegNo}
                  value={r.prescriberRegNo}
                  maxLength={60}
                  onChange={(e) => set(l.key, { prescriberRegNo: e.target.value })}
                />
              </div>
            </fieldset>
          );
        })}
        {tried && !complete ? <Alert tone="danger">{copy.needed}</Alert> : null}
        <div className="flex flex-wrap justify-end gap-[var(--sp-3)]">
          <Button type="button" variant="outline" onClick={onCancel}>
            {copy.cancel}
          </Button>
          <Button type="submit" data-testid="pb-register-save">
            {copy.save}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
