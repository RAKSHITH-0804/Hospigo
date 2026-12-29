'use client';

import { Alert } from '@/components/ui/alert';
import { useRef, useState, type FormEvent } from 'react';
import { SettingBlock } from '@/components/settings/setting-block';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { InputField, SelectField } from '@/components/ui/field';
import { FormActions, FormGrid } from '@/components/ui/form-blocks';
import { staffCopy } from '@/config/staff-copy';
import { saveOpdRules } from '@/lib/settings/client';
import { settingsErrorMessage } from '@/lib/settings/errors';
import type { OpdRules } from '@/lib/settings/types';

const copy = staffCopy.settings.opdRules;

function whole(text: string, min: number, max: number): number | null {
  if (!/^\d+$/.test(text.trim())) {
    return null;
  }
  const n = Number(text);
  return n >= min && n <= max ? n : null;
}

/** The two OPD rules: free follow-up days and free repeat-visit hours. The API checks the numbers again. */
export function OpdRulesForm({ initial, canWrite }: { initial: OpdRules; canWrite: boolean }) {
  const [rules, setRules] = useState(initial);
  const [followUp, setFollowUp] = useState(String(initial.followUpFreeDays));
  const [repeat, setRepeat] = useState(String(initial.repeatVisitFreeHours));
  const [lookback, setLookback] = useState(String(initial.counterTestLookbackDays ?? ''));
  const [lookbackError, setLookbackError] = useState<string | undefined>();
  const [longWait, setLongWait] = useState(String(initial.longWaitMinutes ?? ''));
  const [longWaitError, setLongWaitError] = useState<string | undefined>();
  const [followUpError, setFollowUpError] = useState<string | undefined>();
  const [repeatError, setRepeatError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [paper, setPaper] = useState<'A4' | 'A5'>(initial.defaultPrintPaper ?? 'A5');
  const [cardOn, setCardOn] = useState(initial.patientCardAutoPrint ?? false);
  const [handwriting, setHandwriting] = useState(initial.handwritingConversion ?? true);
  const [mouse, setMouse] = useState(initial.penAllowMouse ?? false);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const { followUpFreeDays: fu, repeatVisitFreeHours: rv } = rules.limits;
  const lb = rules.limits.counterTestLookbackDays;
  const lw = rules.limits.longWaitMinutes;
  // no model installed on the server: the switch stays off and the message says why
  const engineOn = rules.handwritingEngineAvailable ?? false;
  const range = (min: number, max: number) =>
    copy.rangeError.replace('{min}', String(min)).replace('{max}', String(max));

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) {
      return;
    }
    setSaved(false);
    setFormError(null);
    const days = whole(followUp, fu.min, fu.max);
    const hours = whole(repeat, rv.min, rv.max);
    setFollowUpError(days === null ? range(fu.min, fu.max) : undefined);
    setRepeatError(hours === null ? range(rv.min, rv.max) : undefined);
    const remembered = lb ? whole(lookback, lb.min, lb.max) : undefined;
    setLookbackError(lb && remembered === null ? range(lb.min, lb.max) : undefined);
    const waits = lw ? whole(longWait, lw.min, lw.max) : undefined;
    setLongWaitError(lw && waits === null ? range(lw.min, lw.max) : undefined);
    if (days === null || hours === null || remembered === null || waits === null) {
      return;
    }
    busy.current = true;
    setSaving(true);
    const result = await saveOpdRules({
      followUpFreeDays: days,
      repeatVisitFreeHours: hours,
      // only what changed, so an older value is never written again by accident
      ...(remembered !== undefined && remembered !== rules.counterTestLookbackDays
        ? { counterTestLookbackDays: remembered }
        : {}),
      ...(waits !== undefined && waits !== rules.longWaitMinutes ? { longWaitMinutes: waits } : {}),
      ...(paper !== (rules.defaultPrintPaper ?? 'A5') ? { defaultPrintPaper: paper } : {}),
      ...(cardOn !== (rules.patientCardAutoPrint ?? false) ? { patientCardAutoPrint: cardOn } : {}),
      ...(handwriting !== (rules.handwritingConversion ?? true)
        ? { handwritingConversion: handwriting }
        : {}),
      ...(mouse !== (rules.penAllowMouse ?? false) ? { penAllowMouse: mouse } : {}),
    });
    busy.current = false;
    setSaving(false);
    if (!result.ok) {
      setFormError(settingsErrorMessage(result));
      return;
    }
    setRules(result.data);
    setFollowUp(String(result.data.followUpFreeDays));
    setRepeat(String(result.data.repeatVisitFreeHours));
    setLookback(String(result.data.counterTestLookbackDays ?? ''));
    setLongWait(String(result.data.longWaitMinutes ?? ''));
    setPaper(result.data.defaultPrintPaper ?? 'A5');
    setCardOn(result.data.patientCardAutoPrint ?? false);
    setHandwriting(result.data.handwritingConversion ?? true);
    setMouse(result.data.penAllowMouse ?? false);
    setSaved(true);
  }

  return (
    <SettingBlock title={copy.title} description={copy.description}>
      {!rules.persisted ? (
        <p className="type-small text-muted-foreground">{copy.notSavedYet}</p>
      ) : null}
      {!canWrite ? <p className="type-label text-muted-foreground">{copy.readOnly}</p> : null}
      <form onSubmit={(event) => void onSubmit(event)} noValidate>
        <fieldset disabled={!canWrite || saving} className="settings-fieldset">
          <FormGrid minColumn="13.125rem">
            <InputField
              label={copy.followUpLabel}
              hint={copy.followUpHint}
              type="number"
              inputMode="numeric"
              min={fu.min}
              max={fu.max}
              step={1}
              value={followUp}
              onChange={(event) => {
                setFollowUp(event.target.value);
                setFollowUpError(undefined);
                setSaved(false);
              }}
              error={followUpError}
            />
            <InputField
              label={copy.repeatLabel}
              hint={copy.repeatHint}
              type="number"
              inputMode="numeric"
              min={rv.min}
              max={rv.max}
              step={1}
              value={repeat}
              onChange={(event) => {
                setRepeat(event.target.value);
                setRepeatError(undefined);
                setSaved(false);
              }}
              error={repeatError}
            />
            {lb ? (
              <InputField
                label={copy.lookbackLabel}
                hint={copy.lookbackHint}
                type="number"
                inputMode="numeric"
                min={lb.min}
                max={lb.max}
                step={1}
                value={lookback}
                onChange={(event) => {
                  setLookback(event.target.value);
                  setLookbackError(undefined);
                  setSaved(false);
                }}
                error={lookbackError}
              />
            ) : null}
            {lw ? (
              <InputField
                label={copy.longWaitLabel}
                hint={rules.canEditLongWait === false ? copy.longWaitReadOnly : copy.longWaitHint}
                readOnly={rules.canEditLongWait === false}
                type="number"
                inputMode="numeric"
                min={lw.min}
                max={lw.max}
                step={1}
                value={longWait}
                onChange={(event) => {
                  setLongWait(event.target.value);
                  setLongWaitError(undefined);
                  setSaved(false);
                }}
                error={longWaitError}
              />
            ) : null}
            <SelectField
              label={copy.paperLabel}
              hint={copy.paperHint}
              value={paper}
              onChange={(event) => {
                setPaper(event.target.value as 'A4' | 'A5');
                setSaved(false);
              }}
            >
              {(rules.paperChoices ?? ['A4', 'A5']).map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </SelectField>
            <Checkbox
              label={copy.cardLabel}
              hint={copy.cardHint}
              checked={cardOn}
              onChange={(event) => {
                setCardOn(event.target.checked);
                setSaved(false);
              }}
            />
            <Checkbox
              label={copy.handwritingLabel}
              hint={engineOn ? copy.handwritingHint : copy.handwritingMissing}
              checked={engineOn && handwriting}
              disabled={!engineOn}
              onChange={(event) => {
                setHandwriting(event.target.checked);
                setSaved(false);
              }}
            />
            <Checkbox
              label={copy.mouseLabel}
              hint={copy.mouseHint}
              checked={mouse}
              onChange={(event) => {
                setMouse(event.target.checked);
                setSaved(false);
              }}
            />
            {canWrite ? (
              <FormActions className="form-span">
                <Button type="submit" disabled={saving} className="touch-target">
                  {saving ? copy.saving : copy.save}
                </Button>
              </FormActions>
            ) : null}
          </FormGrid>
        </fieldset>
      </form>
      {saved ? (
        <p role="status" className="type-label text-foreground">
          {copy.saved}
        </p>
      ) : null}
      {formError ? <Alert tone="danger">{formError}</Alert> : null}
    </SettingBlock>
  );
}
