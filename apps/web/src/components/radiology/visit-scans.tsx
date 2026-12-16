'use client';

import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { staffCopy } from '@/config/staff-copy';
import { formatDateAndTime } from '@/lib/format-datetime';
import { fill } from '@/lib/opd/clinical-format';
import { patientsApi } from '@/lib/patients/client';
import { shareReport } from '@/lib/radiology/client';
import { radiologyErrorMessage } from '@/lib/radiology/errors';
import { printReportCopy } from '@/lib/radiology/print-report';
import { downloadReportFile, openReportFile } from '@/lib/radiology/report-actions';
import {
  reportOpensInBrowser,
  type VisitStudiesResponse,
  type VisitStudy,
} from '@/lib/radiology/types';

const copy = staffCopy.radiology.visitScans;
const statusWords = staffCopy.radiology.studyStatus;
const formats = staffCopy.radiology.reports.formats;

/**
 * The scans of one visit and their reports, under the doctor's consultation (and for the radiologist or admin who may
 * also send the report to the patient). A PDF opens in the browser and a Word file is downloaded; the file route adds the
 * token on the server, so no token is in any address. The API shows a doctor only the scans of their own visits.
 */
export function VisitScans({
  visitId,
  initial,
}: {
  visitId: string;
  initial: VisitStudiesResponse | null;
}) {
  const [data, setData] = useState(initial);
  const [error, setError] = useState<string | null>(initial ? null : copy.loadError);
  const [busy, setBusy] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  async function reload() {
    const result = await patientsApi<VisitStudiesResponse>(
      `/api/staff/radiology/visits/${encodeURIComponent(visitId)}/studies`,
    );
    if (result.ok) {
      setData(result.data);
      setError(null);
    } else {
      setError(copy.loadError);
    }
  }

  async function send(study: VisitStudy) {
    if (!study.report) return;
    setBusy(study.id);
    setFlash(null);
    setError(null);
    const result = await shareReport(study.report.id);
    setBusy(null);
    if (result.ok) {
      setFlash(copy.sent);
      void reload();
    } else {
      setError(radiologyErrorMessage(result));
    }
  }

  async function print(study: VisitStudy) {
    if (!study.report) return;
    setFlash(null);
    setError(null);
    const outcome = await printReportCopy(study.report);
    if (outcome === 'word') setFlash(copy.printWord);
    if (outcome === 'failed') setError(copy.printFailed);
  }

  if (!data) {
    return (
      <Alert tone="danger">
        {error ?? copy.loadError}{' '}
        <Button type="button" variant="outline" size="sm" onClick={() => void reload()}>
          {copy.retry}
        </Button>
      </Alert>
    );
  }
  // The API sends this flag only to a person who may send the report.
  const mayShare = data.patientHasPhone !== undefined;

  return (
    <section className="consult-card" aria-label={copy.title}>
      <h2 className="section-heading">{copy.title}</h2>
      {data.items.length === 0 ? (
        <p className="type-label text-muted-foreground">{copy.none}</p>
      ) : (
        <ul className="section-stack">
          {data.items.map((study) => (
            <li key={study.id} className="scan-row">
              <span className="type-label-strong">{study.name}</span>
              <Badge variant={study.status === 'REPORTED' ? 'success' : 'neutral'}>
                {statusWords[study.status] ?? study.status}
              </Badge>
              {study.report ? (
                <>
                  <span className="type-small text-muted-foreground">
                    {fill(copy.versionLine, {
                      version: study.report.version,
                      format: formats[study.report.format] ?? study.report.format,
                    })}
                    {study.report.lastSharedAt
                      ? ` · ${fill(copy.sentAt, { when: formatDateAndTime(study.report.lastSharedAt) })}`
                      : ''}
                  </span>
                  <div className="scan-row-actions">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={fill(
                        reportOpensInBrowser(study.report.format)
                          ? copy.openLabel
                          : copy.downloadLabel,
                        { scan: study.name },
                      )}
                      onClick={() => {
                        if (reportOpensInBrowser(study.report!.format)) {
                          openReportFile(study.report!.id);
                        } else {
                          downloadReportFile(study.report!.id);
                        }
                      }}
                    >
                      {reportOpensInBrowser(study.report.format) ? copy.open : copy.download}
                    </Button>
                    {study.report.unseen ? <Badge variant="info">{copy.newBadge}</Badge> : null}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={fill(copy.printLabel, { scan: study.name })}
                      onClick={() => void print(study)}
                    >
                      {copy.print}
                    </Button>
                    {mayShare ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy === study.id || !data.patientHasPhone}
                        aria-label={fill(copy.sendLabel, { scan: study.name })}
                        onClick={() => void send(study)}
                      >
                        {busy === study.id ? copy.sending : copy.send}
                      </Button>
                    ) : null}
                  </div>
                </>
              ) : (
                <span className="type-small text-muted-foreground">{copy.waiting}</span>
              )}
            </li>
          ))}
        </ul>
      )}
      {mayShare && !data.patientHasPhone && data.items.some((s) => s.report) ? (
        <p className="type-small text-muted-foreground">{copy.noPhone}</p>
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
