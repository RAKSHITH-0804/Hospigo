'use client';

import { Alert } from '@/components/ui/alert';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { EmptyState } from '@/components/states/empty-state';
import { Eye } from 'lucide-react';
import { PrintSheet } from '@/components/print/print-sheet';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Panel } from '@/components/ui/panel';
import { TwoLine } from '@/components/ui/two-line';
import { Modal } from '@/components/ui/modal';
import { staffCopy } from '@/config/staff-copy';
import { chooseLogo, chooseTemplate, type ChooserView } from '@/lib/indigo/library';
import { DOC_FIELD_ORDER, sampleItems } from '@/lib/print/form';
import type { PrintDocType, PrintTemplate } from '@/lib/print/types';
import { patientsApi } from '@/lib/patients/client';

const copy = staffCopy.library;
const DOC_TYPES = Object.keys(copy.docTypes);

/**
 * The designs Indigo assigned to this hospital: choose the one that prints for each document (a
 * SuperAdmin for the whole hospital, an Admin for the own branch) and the logo (SuperAdmin). The
 * API decides who may do what; the buttons shown follow what it says the person can do.
 */
export function PrintLibraryScreen({
  view,
  hospitalName = staffCopy.brand,
}: {
  view: ChooserView | null;
  hospitalName?: string;
}) {
  const [looking, setLooking] = useState<{ name: string; template: PrintTemplate } | null>(null);
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  if (!view) {
    return <Alert tone="danger">{copy.loadFailed}</Alert>;
  }
  if (view.templates.length === 0 && view.logos.length === 0) {
    return (
      <div className="sb-page">
        <Panel label={copy.chooserTitle}>
          <EmptyState compact title={copy.chooserEmpty} />
        </Panel>
      </div>
    );
  }
  const scope: 'branch' | 'hospital' = view.canChoose.hospital ? 'hospital' : 'branch';

  async function use(id: string) {
    setBusy(id);
    const result = await chooseTemplate(id, scope);
    setBusy(null);
    setNotice(result.ok ? { ok: true, text: copy.chosen } : { ok: false, text: copy.chooseFailed });
    if (result.ok) {
      router.refresh();
    }
  }
  async function look(id: string, name: string) {
    setBusy(id);
    const result = await patientsApi<PrintTemplate>(
      `/api/staff/print-library/templates/${encodeURIComponent(id)}`,
    );
    setBusy(null);
    if (result.ok) {
      setLooking({ name, template: result.data });
    } else {
      setNotice({ ok: false, text: copy.viewFailed });
    }
  }
  async function useLogo(id: string) {
    setBusy(id);
    const result = await chooseLogo(id);
    setBusy(null);
    setNotice(
      result.ok ? { ok: true, text: copy.logoChosen } : { ok: false, text: copy.chooseFailed },
    );
  }

  return (
    <div className="sb-page">
      <p className="type-label text-muted-foreground">{copy.chooserHint}</p>
      <p className="type-small">{scope === 'hospital' ? copy.forHospital : copy.forBranch}</p>
      {notice ? (
        <p role={notice.ok ? 'status' : 'alert'} className="type-small">
          {notice.text}
        </p>
      ) : null}
      <div className="settings-columns">
        {DOC_TYPES.map((docType) => {
          const mine = view.templates.filter((t) => t.docType === docType);
          if (mine.length === 0) {
            return null;
          }
          return (
            <Panel key={docType} title={copy.docTypes[docType] ?? docType}>
              <ul>
                {mine.map((t) => (
                  <li key={t.id} className="sb-design">
                    <TwoLine
                      primary={t.name}
                      secondary={[t.paper, t.description].filter(Boolean).join(' · ')}
                    />
                    <span className="flex items-center gap-[var(--space-2)]">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy !== null}
                        onClick={() => void look(t.id, t.name)}
                      >
                        <Eye aria-hidden="true" className="mr-1" />
                        {copy.view}
                      </Button>
                      <span className="row-slot">
                        {t.active ? (
                          <Badge variant="success">{copy.inUse}</Badge>
                        ) : (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={busy !== null || !view.canChoose[scope]}
                            onClick={() => void use(t.id)}
                          >
                            {copy.use}
                          </Button>
                        )}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
          );
        })}
        {view.logos.length > 0 && view.canChoose.hospital ? (
          <Panel title={copy.logosHeading}>
            <ul>
              {view.logos.map((l) => (
                <li key={l.id} className="sb-design">
                  <span className="flex items-center gap-[var(--space-2)] type-small">
                    <img
                      src={`/api/staff/print-library/logos/${encodeURIComponent(l.id)}/image`}
                      alt={l.name}
                      className="library-logo"
                    />
                    {l.name}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy !== null}
                    onClick={() => void useLogo(l.id)}
                  >
                    {copy.logoUse}
                  </Button>
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}
      </div>
      {looking ? (
        <Modal
          wide
          title={copy.viewTitle.replace('{name}', looking.name)}
          onClose={() => setLooking(null)}
          footer={
            <Button type="button" variant="outline" onClick={() => setLooking(null)}>
              {staffCopy.modal.close}
            </Button>
          }
        >
          <p className="type-small text-muted-foreground">{copy.viewHint}</p>
          <div className="sb-preview">
            <div className="print-paper-wrap">
              <PrintSheet
                template={looking.template}
                items={sampleItems(
                  [...DOC_FIELD_ORDER[looking.template.docType as PrintDocType]],
                  hospitalName,
                )}
              />
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
