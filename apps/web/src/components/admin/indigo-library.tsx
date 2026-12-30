'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { InputField, SelectField } from '@/components/ui/field';
import { FileField, FormActions, FormCard, FormGrid } from '@/components/ui/form-blocks';
import { PageHeader } from '@/components/ui/page-header';
import { Panel } from '@/components/ui/panel';
import { TwoLine } from '@/components/ui/two-line';
import { staffCopy } from '@/config/staff-copy';
import { fill } from '@/lib/opd/clinical-format';
import {
  addSamples,
  createLibraryTemplate,
  getHospitalLibrary,
  LIBRARY_PRESETS,
  retireLibraryTemplate,
  saveHospitalLibrary,
  uploadLibraryLogo,
  type LibraryOverview,
} from '@/lib/indigo/library';

const copy = staffCopy.library;
const DOC_TYPES = Object.keys(copy.docTypes);

type TemplateRow = LibraryOverview['templates'][number];

type Notice = { ok: boolean; text: string } | null;

function Message({ notice }: { notice: Notice }) {
  if (!notice) {
    return null;
  }
  return <Alert tone={notice.ok ? 'success' : 'danger'}>{notice.text}</Alert>;
}

/** Assign the library to one hospital: which templates and logos it may choose from. */
function AssignPanel({
  overview,
  hospitals,
}: {
  overview: LibraryOverview;
  hospitals: Array<{ id: string; name: string }>;
}) {
  const [hospitalId, setHospitalId] = useState(hospitals[0]?.id ?? '');
  const [templates, setTemplates] = useState<string[]>([]);
  const [logos, setLogos] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  useEffect(() => {
    if (!hospitalId) {
      return undefined;
    }
    let stopped = false;
    setNotice(null);
    void getHospitalLibrary(hospitalId).then((result) => {
      if (!stopped && result.ok) {
        setTemplates(result.data.templateIds);
        setLogos(result.data.logoIds);
      }
    });
    return () => {
      stopped = true;
    };
  }, [hospitalId]);

  const toggle = (list: string[], set: (v: string[]) => void, id: string, on: boolean) =>
    set(on ? [...list, id] : list.filter((x) => x !== id));

  async function save() {
    setBusy(true);
    const result = await saveHospitalLibrary(hospitalId, {
      templateIds: templates,
      logoIds: logos,
    });
    setBusy(false);
    setNotice(
      result.ok ? { ok: true, text: copy.assignSaved } : { ok: false, text: copy.assignFailed },
    );
  }

  return (
    <FormCard title={copy.assignHeading}>
      <FormGrid>
        <SelectField
          label={staffCopy.terms.chooseHospital}
          value={hospitalId}
          onChange={(event) => setHospitalId(event.target.value)}
        >
          {hospitals.map((h) => (
            <option key={h.id} value={h.id}>
              {h.name}
            </option>
          ))}
        </SelectField>
      </FormGrid>
      <div className="hq-b-groups">
        {DOC_TYPES.map((docType) => {
          const mine = overview.templates.filter((t) => t.docType === docType && !t.retired);
          if (mine.length === 0) {
            return null;
          }
          return (
            <fieldset key={docType} className="hq-b-group">
              <legend className="type-label-strong">{copy.docTypes[docType]}</legend>
              {mine.map((t) => (
                <label key={t.id} className="hq-b-check">
                  <input
                    type="checkbox"
                    checked={templates.includes(t.id)}
                    disabled={busy}
                    onChange={(event) =>
                      toggle(templates, setTemplates, t.id, event.target.checked)
                    }
                  />
                  {t.name}
                </label>
              ))}
            </fieldset>
          );
        })}
        {overview.logos.length > 0 ? (
          <fieldset className="hq-b-group">
            <legend className="type-label-strong">{copy.logosHeading}</legend>
            {overview.logos.map((l) => (
              <label key={l.id} className="hq-b-check">
                <input
                  type="checkbox"
                  checked={logos.includes(l.id)}
                  disabled={busy}
                  onChange={(event) => toggle(logos, setLogos, l.id, event.target.checked)}
                />
                {l.name}
              </label>
            ))}
          </fieldset>
        ) : null}
      </div>
      <Message notice={notice} />
      <FormActions footer>
        <Button type="button" disabled={busy || !hospitalId} onClick={() => void save()}>
          {copy.assignSave}
        </Button>
      </FormActions>
    </FormCard>
  );
}

/**
 * The Indigo Owner's template library: add the designed samples, make new templates, add logos and
 * decide which hospital may choose what. Only the Owner reaches this screen (the API refuses others).
 */
export function IndigoLibrary({
  overview,
  hospitals,
}: {
  overview: LibraryOverview;
  hospitals: Array<{ id: string; name: string }>;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [docType, setDocType] = useState(DOC_TYPES[0]!);
  const [copyOf, setCopyOf] = useState('');
  const [preset, setPreset] = useState('');
  const [name, setName] = useState('');
  const [logoName, setLogoName] = useState('');
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPick, setLogoPick] = useState(0);
  const hasMissing = overview.samplesMissing > 0;
  const noTemplates = overview.templates.length === 0;
  const noLogos = overview.logos.length === 0;
  const hasHospitals = hospitals.length > 0;

  async function samples() {
    setBusy(true);
    const result = await addSamples();
    setBusy(false);
    if (result.ok) {
      setNotice({
        ok: true,
        text:
          result.data.added > 0
            ? fill(copy.samplesAdded, { count: result.data.added })
            : copy.samplesNone,
      });
      router.refresh();
    } else {
      setNotice({ ok: false, text: copy.createFailed });
    }
  }

  async function create(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    const result = await createLibraryTemplate(
      copyOf ? { name, copyOf } : { name, docType, preset: preset || 'A5_FULL' },
    );
    setBusy(false);
    if (result.ok) {
      setNotice({ ok: true, text: copy.created });
      setName('');
      router.refresh();
    } else {
      setNotice({ ok: false, text: copy.createFailed });
    }
  }

  async function retire(id: string) {
    setBusy(true);
    const result = await retireLibraryTemplate(id);
    setBusy(false);
    setNotice(
      result.ok ? { ok: true, text: copy.retired } : { ok: false, text: copy.createFailed },
    );
    if (result.ok) {
      router.refresh();
    }
  }

  async function addLogo(event: FormEvent) {
    event.preventDefault();
    if (!logoFile) {
      return;
    }
    setBusy(true);
    const ok = await uploadLibraryLogo(logoName, logoFile);
    setBusy(false);
    setNotice(ok ? { ok: true, text: copy.logoAdded } : { ok: false, text: copy.logoFailed });
    if (ok) {
      setLogoName('');
      setLogoFile(null);
      setLogoPick((n) => n + 1);
      router.refresh();
    }
  }

  const columns: DataTableColumn<TemplateRow>[] = [
    {
      id: 'name',
      header: copy.templateName,
      cell: (t) => (
        <TwoLine
          primary={t.name}
          secondary={fill(copy.assignedTo, { count: t.hospitalIds.length })}
        />
      ),
    },
    {
      id: 'document',
      labelOnPhone: true,
      header: copy.templateDocType,
      cell: (t) => copy.docTypes[t.docType],
    },
    {
      id: 'paper',
      labelOnPhone: true,
      header: staffCopy.settings.printing.paperLabel,
      cell: (t) => t.paper,
    },
    {
      id: 'actions',
      header: staffCopy.patients.search.columns.actions,
      align: 'end',
      cell: (t) =>
        t.retired ? (
          <Badge variant="neutral">{copy.retiredTag}</Badge>
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => void retire(t.id)}
          >
            {copy.retire}
          </Button>
        ),
    },
  ];
  const rows = DOC_TYPES.flatMap((type) => overview.templates.filter((t) => t.docType === type));

  return (
    <div className="section-stack content-container-inner">
      <PageHeader
        title={copy.consoleTitle}
        description={copy.consoleHint}
        actions={
          <Button type="button" disabled={busy} onClick={() => void samples()}>
            {busy ? copy.addingSamples : copy.addSamples}
          </Button>
        }
      />
      {hasMissing ? (
        <p className="type-small">
          {fill(copy.samplesMissing, { count: overview.samplesMissing })}
        </p>
      ) : null}
      <Message notice={notice} />

      <form onSubmit={(event) => void create(event)}>
        <FormCard title={copy.newTemplate} description={copy.newTemplateHint}>
          <FormGrid>
            <InputField
              label={copy.templateName}
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
            <SelectField
              label={copy.templateCopyOf}
              value={copyOf}
              onChange={(e) => setCopyOf(e.target.value)}
            >
              <option value="">{copy.presetNone}</option>
              {overview.templates
                .filter((t) => !t.retired)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {copy.docTypes[t.docType]} · {t.name}
                  </option>
                ))}
            </SelectField>
            {copyOf ? null : (
              <>
                <SelectField
                  label={copy.templateDocType}
                  value={docType}
                  onChange={(e) => setDocType(e.target.value)}
                >
                  {DOC_TYPES.map((d) => (
                    <option key={d} value={d}>
                      {copy.docTypes[d]}
                    </option>
                  ))}
                </SelectField>
                <SelectField
                  label={copy.templatePreset}
                  value={preset}
                  onChange={(e) => setPreset(e.target.value)}
                >
                  <option value="">{copy.presetNone}</option>
                  {LIBRARY_PRESETS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </SelectField>
              </>
            )}
          </FormGrid>
          <FormActions footer>
            <Button type="submit" disabled={busy || name.trim() === ''}>
              {busy ? copy.creating : copy.createTemplate}
            </Button>
          </FormActions>
        </FormCard>
      </form>

      <Panel title={copy.templatesHeading} table>
        {noTemplates ? (
          <p className="type-small text-muted-foreground">{copy.noTemplates}</p>
        ) : (
          <DataTable<TemplateRow> caption={copy.templatesHeading} rows={rows} columns={columns} />
        )}
      </Panel>

      <form onSubmit={(event) => void addLogo(event)}>
        <FormCard title={copy.logosHeading}>
          {noLogos ? (
            <p className="type-small text-muted-foreground">{copy.noLogos}</p>
          ) : (
            <ul className="hq-b-logos">
              {overview.logos.map((l) => (
                <li key={l.id} className="hq-b-logo type-small">
                  <img
                    src={`/api/staff/indigo/library/logos/${encodeURIComponent(l.id)}/image`}
                    alt={l.name}
                    className="library-logo"
                  />
                  <span>
                    {l.name} · {fill(copy.assignedTo, { count: l.hospitalIds.length })}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <FormGrid className="hq-b-logo-fields">
            <InputField
              label={copy.logoName}
              value={logoName}
              onChange={(e) => setLogoName(e.target.value)}
              required
            />
            <FileField
              label={copy.uploadLogo}
              accept="image/png,image/jpeg"
              file={logoFile}
              inputKey={logoPick}
              onChange={setLogoFile}
            />
          </FormGrid>
          <FormActions footer>
            <Button
              type="submit"
              variant="outline"
              disabled={busy || !logoFile || logoName.trim() === ''}
            >
              {copy.logoAdd}
            </Button>
          </FormActions>
        </FormCard>
      </form>

      {hasHospitals ? <AssignPanel overview={overview} hospitals={hospitals} /> : null}
    </div>
  );
}
