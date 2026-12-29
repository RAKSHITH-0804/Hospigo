'use client';

import { useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { InputField, TextareaField } from '@/components/ui/field';
import { FormActions } from '@/components/ui/form-blocks';
import { radiologyReportConfig } from '@/config/radiology-reports';
import { staffCopy } from '@/config/staff-copy';
import { formatDateAndTime } from '@/lib/format-datetime';
import { fill } from '@/lib/opd/clinical-format';
import {
  editTypedReport,
  listReportVersions,
  loadTypedReport,
  saveTypedReport,
} from '@/lib/radiology/client';
import { savedMessage } from '@/lib/radiology/delivery';
import { radiologyErrorMessage } from '@/lib/radiology/errors';
import { replaceReport, uploadReport } from '@/lib/radiology/upload-client';
import {
  radiologyReportFileHref,
  reportOpensInBrowser,
  type ReportVersion,
} from '@/lib/radiology/types';

const copy = staffCopy.radiology.reports;
const megabytes = Math.round(radiologyReportConfig.maxBytes / (1024 * 1024));

/** A link that opens a report: a PDF (or a typed report) opens in the browser, a Word file downloads. No token in it. */
export function ReportLink({ id, format, label }: { id: string; format: string; label?: string }) {
  return (
    <a
      className="text-primary underline-offset-4 hover:underline"
      href={radiologyReportFileHref(id)}
      target="_blank"
      rel="noopener noreferrer"
    >
      {label ?? (reportOpensInBrowser(format) ? copy.open : copy.download)}
    </a>
  );
}

/**
 * The form to upload a report file: the first report, or (replacing) a new version with the written reason. The caller puts
 * it in a dialog or in a panel. The API reads the real file and decides every permission; this form only keeps the file
 * chooser and the messages tidy.
 */
export function ReportUploadForm({
  studyId,
  replacing,
  onSaved,
  onCancel,
}: {
  studyId: string;
  replacing: boolean;
  onSaved: (message: string) => void;
  onCancel: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  async function save() {
    if (inFlight.current) {
      return;
    }
    if (!file) {
      setError(copy.noFile);
      return;
    }
    if (file.size > radiologyReportConfig.maxBytes) {
      setError(staffCopy.radiology.errors.reasons.TOO_BIG ?? copy.noFile);
      return;
    }
    inFlight.current = true;
    setSaving(true);
    setError(null);
    const result = replacing
      ? await replaceReport(studyId, file, reason)
      : await uploadReport(studyId, file);
    inFlight.current = false;
    setSaving(false);
    if (result.ok) {
      onSaved(savedMessage(replacing ? copy.replaced : copy.saved, result.data.delivery));
    } else {
      setError(radiologyErrorMessage(result));
    }
  }

  const reasonOk = !replacing || reason.trim().length >= 3;
  return (
    <form
      className="section-stack"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <fieldset disabled={saving} className="section-stack">
        <InputField
          label={copy.fileLabel}
          required
          hint={fill(copy.fileHint, { size: megabytes })}
          type="file"
          accept={radiologyReportConfig.accept}
          onChange={(event) => {
            setFile(event.target.files?.[0] ?? null);
            setError(null);
          }}
        />
        {/* the chooser cuts a long name short, so the chosen name is repeated here where it can wrap */}
        {file ? <p className="type-small min-w-0 break-all">{file.name}</p> : null}
        {replacing ? (
          <TextareaField
            label={copy.reasonLabel}
            required
            hint={copy.reasonHint}
            value={reason}
            maxLength={300}
            autoComplete="off"
            onChange={(event) => setReason(event.target.value)}
          />
        ) : null}
      </fieldset>
      <FormActions footer>
        <Button type="button" variant="outline" disabled={saving} onClick={onCancel}>
          {copy.cancel}
        </Button>
        <Button type="submit" className="touch-target" disabled={saving || !file || !reasonOk}>
          {saving ? copy.saving : replacing ? copy.saveReplace : copy.save}
        </Button>
      </FormActions>
    </form>
  );
}

/**
 * The form to type a report: Findings and Impression (and, for an edit, why it is changed). An edit is a NEW version; the
 * text of the current typed report is loaded into it. Only the radiologist sees the buttons that open this; the API refuses
 * everyone else.
 */
export function ReportTypedForm({
  studyId,
  editing,
  currentReportId,
  currentIsTyped,
  onSaved,
  onCancel,
}: {
  studyId: string;
  /** True when a report already exists (the save is then a new version and needs a reason). */
  editing: boolean;
  /** The current report (to fill the form with its text when it is a typed one). */
  currentReportId: string | null;
  currentIsTyped: boolean;
  onSaved: (message: string) => void;
  onCancel: () => void;
}) {
  const prefill = editing && currentIsTyped && currentReportId !== null;
  const [findings, setFindings] = useState('');
  const [impression, setImpression] = useState('');
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(prefill);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  useEffect(() => {
    if (!prefill || currentReportId === null) {
      return;
    }
    let live = true;
    void loadTypedReport(currentReportId).then((result) => {
      if (!live) {
        return;
      }
      setLoading(false);
      if (result.ok) {
        setFindings(result.data.report.findings);
        setImpression(result.data.report.impression);
      } else {
        setError(copy.typedLoadError);
      }
    });
    return () => {
      live = false;
    };
  }, [prefill, currentReportId]);

  async function save() {
    if (inFlight.current) {
      return;
    }
    if (!findings.trim() || !impression.trim()) {
      setError(copy.typedNeedsText);
      return;
    }
    inFlight.current = true;
    setSaving(true);
    setError(null);
    const body = {
      findings,
      impression,
      ...(editing ? { reason: reason.trim() } : {}),
    };
    const result = editing
      ? await editTypedReport(studyId, body)
      : await saveTypedReport(studyId, body);
    inFlight.current = false;
    setSaving(false);
    if (result.ok) {
      onSaved(savedMessage(editing ? copy.typedEdited : copy.typedSaved, result.data.delivery));
    } else {
      setError(radiologyErrorMessage(result));
    }
  }

  const ready =
    !loading &&
    findings.trim().length > 0 &&
    impression.trim().length > 0 &&
    (!editing || reason.trim().length >= 3);
  return (
    <form
      className="section-stack"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      {loading ? <p className="type-label text-muted-foreground">{copy.typedLoading}</p> : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <fieldset disabled={saving || loading} className="section-stack">
        <TextareaField
          label={copy.findingsLabel}
          required
          hint={copy.findingsHint}
          value={findings}
          maxLength={20000}
          onChange={(event) => setFindings(event.target.value)}
        />
        <TextareaField
          label={copy.impressionLabel}
          required
          hint={copy.impressionHint}
          value={impression}
          maxLength={5000}
          onChange={(event) => setImpression(event.target.value)}
        />
        {editing ? (
          <TextareaField
            label={copy.typedReasonLabel}
            required
            hint={copy.reasonHint}
            value={reason}
            maxLength={300}
            autoComplete="off"
            onChange={(event) => setReason(event.target.value)}
          />
        ) : null}
      </fieldset>
      <FormActions footer>
        <Button type="button" variant="outline" disabled={saving} onClick={onCancel}>
          {copy.cancel}
        </Button>
        <Button type="submit" className="touch-target" disabled={saving || !ready}>
          {saving ? copy.typedSaving : editing ? copy.saveTypedEdit : copy.saveTyped}
        </Button>
      </FormActions>
    </form>
  );
}

/** Every version of a report, newest first: who saved it, when, why, and a link to open it. */
export function ReportVersionsList({ studyId, canRead }: { studyId: string; canRead: boolean }) {
  const [items, setItems] = useState<ReportVersion[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    void listReportVersions(studyId).then((result) => {
      if (!live) {
        return;
      }
      if (result.ok) {
        setItems(result.data.items);
      } else {
        setFailed(true);
      }
    });
    return () => {
      live = false;
    };
  }, [studyId]);

  return (
    <div className="section-stack">
      {failed ? <Alert tone="danger">{copy.versionsLoadError}</Alert> : null}
      {items && items.length === 0 ? (
        <p className="type-label text-muted-foreground">{copy.noVersions}</p>
      ) : null}
      <ul className="rad-versions">
        {(items ?? []).map((v) => (
          <li key={v.id}>
            <p className="type-label-strong">
              {fill(copy.versionRow, {
                version: v.version,
                format: copy.formats[v.format] ?? v.format,
                name: v.uploadedBy.name,
              })}{' '}
              <Badge variant={v.isCurrent ? 'success' : 'neutral'}>
                {v.isCurrent ? copy.current : copy.older}
              </Badge>
            </p>
            <p className="type-small text-muted-foreground">
              {v.sizeBytes === null
                ? formatDateAndTime(v.createdAt)
                : fill(copy.versionMeta, {
                    when: formatDateAndTime(v.createdAt),
                    size: `${Math.max(Math.round(v.sizeBytes / 1024), 1)} KB`,
                  })}
            </p>
            {v.reason ? (
              <p className="type-small">{fill(copy.versionReason, { reason: v.reason })}</p>
            ) : null}
            {canRead ? <ReportLink id={v.id} format={v.format} /> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
