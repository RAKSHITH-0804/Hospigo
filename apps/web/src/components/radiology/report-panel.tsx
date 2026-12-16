'use client';

import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { staffCopy } from '@/config/staff-copy';
import { fill } from '@/lib/opd/clinical-format';
import { loadStudy, shareReport } from '@/lib/radiology/client';
import { radiologyErrorMessage } from '@/lib/radiology/errors';
import { printReportCopy } from '@/lib/radiology/print-report';
import {
  radiologyReportFileHref,
  reportOpensInBrowser,
  type StudyRow,
} from '@/lib/radiology/types';
import { ReportLink, ReportTypedForm, ReportUploadForm, ReportVersionsList } from './report-forms';

const copy = staffCopy.radiology.reports;

/** What the person may do with the report of a scan (the API checks every one again). */
export type ReportRights = {
  read: boolean;
  /** The first report file. */
  upload: boolean;
  /** A new file version. */
  version: boolean;
  /** Typing and editing the report text (the radiologist). */
  type: boolean;
  /** Telling the patient. */
  share: boolean;
};

type Mode = null | 'upload' | 'replace' | 'typed' | 'versions';

/**
 * The report part of a finished scan, inside the scan's dialog on the work list: the current report with Open, Print
 * copy and Download, who may send it, upload it (first file or new version), type it, and its versions. The forms open
 * in place (no second dialog). After a save the scan is read again so the dialog and the list show the new state.
 */
export function ReportPanel({
  study,
  rights,
  onChanged,
}: {
  study: StudyRow;
  rights: ReportRights;
  onChanged: (row: StudyRow) => void;
}) {
  const [row, setRow] = useState(study);
  const [mode, setMode] = useState<Mode>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | 'send' | 'print'>(null);
  const report = row.report;

  async function saved(message: string) {
    setMode(null);
    setFlash(message);
    setError(null);
    const fresh = await loadStudy(row.id);
    if (fresh.ok) {
      setRow(fresh.data);
      onChanged(fresh.data);
    }
  }

  async function send() {
    if (!report) return;
    setBusy('send');
    setFlash(null);
    setError(null);
    const result = await shareReport(report.id);
    setBusy(null);
    if (result.ok) {
      setFlash(copy.sent);
    } else {
      setError(radiologyErrorMessage(result));
    }
  }

  async function print() {
    if (!report) return;
    setBusy('print');
    setFlash(null);
    setError(null);
    const outcome = await printReportCopy(report);
    setBusy(null);
    if (outcome === 'word') setFlash(copy.printWord);
    if (outcome === 'failed') setError(copy.printFailed);
  }

  return (
    <section className="section-stack" aria-label={copy.panelHeading}>
      <h3 className="type-label-strong">{copy.panelHeading}</h3>
      {mode === null ? (
        <>
          {report ? (
            <p className="type-label">
              {fill(copy.panelCurrent, {
                version: report.version,
                format: copy.formats[report.format] ?? report.format,
              })}{' '}
              <Badge variant="success">{copy.current}</Badge>
            </p>
          ) : (
            <p className="type-label text-muted-foreground">{copy.panelNone}</p>
          )}
          <div className="flex flex-wrap items-center gap-[var(--space-2)]">
            {report && rights.read ? (
              <>
                {reportOpensInBrowser(report.format) ? (
                  <ReportLink id={report.id} format={report.format} label={copy.open} />
                ) : null}
                <a
                  className="text-primary underline-offset-4 hover:underline"
                  href={radiologyReportFileHref(report.id)}
                  download
                >
                  {copy.download}
                </a>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy !== null}
                  aria-label={fill(copy.printLabel, { name: row.patient.name })}
                  onClick={() => void print()}
                >
                  {copy.print}
                </Button>
              </>
            ) : null}
            {report && rights.share ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy !== null}
                aria-label={fill(copy.sendLabel, { name: row.patient.name })}
                onClick={() => void send()}
              >
                {busy === 'send' ? copy.sending : copy.send}
              </Button>
            ) : null}
            {!report && row.status === 'DONE' && rights.upload ? (
              <Button
                type="button"
                className="touch-target"
                aria-label={fill(copy.uploadLabel, { name: row.patient.name })}
                onClick={() => setMode('upload')}
              >
                {copy.upload}
              </Button>
            ) : null}
            {!report && row.status === 'DONE' && rights.type ? (
              <Button
                type="button"
                variant={rights.upload ? 'outline' : 'default'}
                className="touch-target"
                aria-label={fill(copy.typeLabel, { name: row.patient.name })}
                onClick={() => setMode('typed')}
              >
                {copy.type}
              </Button>
            ) : null}
            {report && rights.version ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label={fill(copy.replaceLabel, { name: row.patient.name })}
                onClick={() => setMode('replace')}
              >
                {copy.replace}
              </Button>
            ) : null}
            {report && rights.type ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label={fill(copy.editTypedLabel, { name: row.patient.name })}
                onClick={() => setMode('typed')}
              >
                {report.format === 'TYPED' ? copy.editTyped : copy.typeNewVersion}
              </Button>
            ) : null}
            {report && (rights.read || rights.upload) ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label={fill(copy.versionsLabel, { name: row.patient.name })}
                onClick={() => setMode('versions')}
              >
                {copy.versions}
              </Button>
            ) : null}
          </div>
        </>
      ) : null}
      {mode === 'upload' || mode === 'replace' ? (
        <ReportUploadForm
          studyId={row.id}
          replacing={mode === 'replace'}
          onSaved={(message) => void saved(message)}
          onCancel={() => setMode(null)}
        />
      ) : null}
      {mode === 'typed' ? (
        <ReportTypedForm
          studyId={row.id}
          editing={report !== null}
          currentReportId={report?.id ?? null}
          currentIsTyped={report?.format === 'TYPED'}
          onSaved={(message) => void saved(message)}
          onCancel={() => setMode(null)}
        />
      ) : null}
      {mode === 'versions' ? (
        <>
          <ReportVersionsList studyId={row.id} canRead={rights.read} />
          <div>
            <Button type="button" variant="outline" onClick={() => setMode(null)}>
              {copy.close}
            </Button>
          </div>
        </>
      ) : null}
      {flash ? (
        <p role="status" className="type-label text-foreground">
          {flash}
        </p>
      ) : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
    </section>
  );
}
