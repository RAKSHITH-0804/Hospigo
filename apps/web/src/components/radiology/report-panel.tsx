'use client';

import { useEffect, useId, useState, type ReactNode } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FormActions } from '@/components/ui/form-blocks';
import { staffCopy } from '@/config/staff-copy';
import { formatDateAndTime } from '@/lib/format-datetime';
import { fill } from '@/lib/opd/clinical-format';
import { loadStudy, shareReport } from '@/lib/radiology/client';
import { radiologyErrorMessage } from '@/lib/radiology/errors';
import { printReportCopy } from '@/lib/radiology/print-report';
import { downloadReportFile, openReportFile } from '@/lib/radiology/report-actions';
import { reportOpensInBrowser, type StudyDelivery, type StudyRow } from '@/lib/radiology/types';
import { ReportTypedForm, ReportUploadForm, ReportVersionsList } from './report-forms';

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
  onClose,
  children,
}: {
  study: StudyRow;
  rights: ReportRights;
  onChanged: (row: StudyRow) => void;
  /** Closes the window around this part; with it the foot of the window carries Close. */
  onClose?: () => void;
  /** What the window says below the report (who did the scan, what was used). */
  children?: ReactNode;
}) {
  const [row, setRow] = useState(study);
  const [mode, setMode] = useState<Mode>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | 'send' | 'print'>(null);
  const report = row.report;
  const gid = useId();
  const [delivery, setDelivery] = useState<StudyDelivery | null>(null);

  // whether the current report reached the patient (shown next to Send)
  useEffect(() => {
    let live = true;
    if (row.report) {
      void loadStudy(row.id).then((result) => {
        if (live && result.ok) {
          setDelivery(result.data.delivery ?? null);
        }
      });
    }
    return () => {
      live = false;
    };
  }, [row.id, row.report]);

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
      setDelivery({ sent: true, at: new Date().toISOString(), reason: null });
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

  const sentLine = !delivery
    ? null
    : delivery.sent
      ? fill(copy.lastSent.sent!, { when: formatDateAndTime(delivery.at ?? '') })
      : (copy.lastSent[delivery.reason ?? 'NOT_TRIED'] ?? copy.lastSent.NOT_TRIED);
  const name = row.patient.name;
  // the one main action of the foot: the first report, or opening the current one
  const first = !report && row.status === 'DONE';
  const canAdd = first && (rights.upload || rights.type);
  const opens = Boolean(report && rights.read && reportOpensInBrowser(report.format));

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
          {report && rights.read ? (
            <div
              role="group"
              aria-labelledby={`${gid}-view`}
              className="dialog-group rad-report-row"
            >
              <div className="dialog-group-head">
                <h4 id={`${gid}-view`} className="type-label-strong">
                  {copy.groupView}
                </h4>
                <p className="type-label text-muted-foreground">{copy.groupViewHint}</p>
              </div>
              <div className="dialog-group-actions">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={fill(copy.downloadLabel, { name })}
                  onClick={() => downloadReportFile(report.id)}
                >
                  {copy.download}
                </Button>
              </div>
            </div>
          ) : null}
          {report && (rights.read || rights.share) ? (
            <div
              role="group"
              aria-labelledby={`${gid}-print`}
              className="dialog-group rad-report-row"
            >
              <div className="dialog-group-head">
                <h4 id={`${gid}-print`} className="type-label-strong">
                  {copy.groupPrint}
                </h4>
                <p className="type-label text-muted-foreground">{copy.groupPrintHint}</p>
              </div>
              <div className="dialog-group-actions">
                {rights.read ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy !== null}
                    aria-label={fill(copy.printLabel, { name })}
                    onClick={() => void print()}
                  >
                    {copy.print}
                  </Button>
                ) : null}
                {rights.share ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy !== null}
                    aria-label={fill(copy.sendLabel, { name })}
                    onClick={() => void send()}
                  >
                    {busy === 'send' ? copy.sending : copy.send}
                  </Button>
                ) : null}
              </div>
              {rights.share && sentLine ? (
                <p className="type-label text-muted-foreground">{sentLine}</p>
              ) : null}
            </div>
          ) : null}
          {report && (rights.version || rights.type || rights.read || rights.upload) ? (
            <div
              role="group"
              aria-labelledby={`${gid}-change`}
              className="dialog-group rad-report-row"
            >
              <div className="dialog-group-head">
                <h4 id={`${gid}-change`} className="type-label-strong">
                  {copy.groupChange}
                </h4>
                <p className="type-label text-muted-foreground">{copy.groupChangeHint}</p>
              </div>
              <div className="dialog-group-actions">
                {report && rights.version ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={fill(copy.replaceLabel, { name })}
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
                    aria-label={fill(copy.editTypedLabel, { name })}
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
                    aria-label={fill(copy.versionsLabel, { name })}
                    onClick={() => setMode('versions')}
                  >
                    {copy.versions}
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}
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
      {mode === 'versions' ? <ReportVersionsList studyId={row.id} canRead={rights.read} /> : null}
      {flash ? (
        <p role="status" className="type-label text-foreground">
          {flash}
        </p>
      ) : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {children}
      {mode === 'versions' || (mode === null && (onClose || canAdd || opens)) ? (
        <FormActions footer>
          {mode === 'versions' ? (
            <Button
              type="button"
              variant="outline"
              className="touch-target"
              onClick={() => setMode(null)}
            >
              {copy.backToReport}
            </Button>
          ) : null}
          {onClose ? (
            <Button
              type="button"
              variant={mode === null && (canAdd || opens) ? 'outline' : 'default'}
              className="touch-target"
              onClick={onClose}
            >
              {copy.close}
            </Button>
          ) : null}
          {mode === null && first && rights.type ? (
            <Button
              type="button"
              variant={rights.upload ? 'outline' : 'default'}
              className="touch-target"
              aria-label={fill(copy.typeLabel, { name })}
              onClick={() => setMode('typed')}
            >
              {copy.type}
            </Button>
          ) : null}
          {mode === null && first && rights.upload ? (
            <Button
              type="button"
              className="touch-target"
              aria-label={fill(copy.uploadLabel, { name })}
              onClick={() => setMode('upload')}
            >
              {copy.upload}
            </Button>
          ) : null}
          {mode === null && opens && report ? (
            <Button
              type="button"
              className="touch-target"
              aria-label={fill(copy.openLabel, { name })}
              onClick={() => openReportFile(report.id)}
            >
              {copy.open}
            </Button>
          ) : null}
        </FormActions>
      ) : null}
    </section>
  );
}
