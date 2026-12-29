'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { InputField, SelectField, TextareaField } from '@/components/ui/field';
import { Modal } from '@/components/ui/modal';
import { StockPicker } from '@/components/pharmacy/stock-picker';
import { formatPaise } from '@/config/money';
import { staffScreenConfig } from '@/config/settings';
import { staffCopy } from '@/config/staff-copy';
import { hospitalTodayIso } from '@/lib/dates/calendar';
import { newIdempotencyKey } from '@/lib/opd/client';
import { listMedicines } from '@/lib/pharmacy/client';
import {
  checkLines,
  newLine,
  sentLineRows,
  withMedicine,
  type LineDraft,
  type PickedMedicine,
} from '@/lib/pharmacy/receive-draft';
import { listSuppliers } from '@/lib/pharmacy/supplier-client';
import type { SupplierRow } from '@/lib/pharmacy/supplier-types';
import { previewReceipt, saveReceipt } from '@/lib/pharmacy/stock-client';
import { stockErrorMessage } from '@/lib/pharmacy/stock-errors';
import { breakdownText, entryUnitWord, entryUnitsFor, packWord } from '@/lib/pharmacy/stock-format';
import type { PreviewResponse, ReceiptResult } from '@/lib/pharmacy/stock-types';

const copy = staffCopy.pharmacy.stock.receive;

/**
 * Receive goods: supplier, invoice number, then one item per medicine and batch. The totals under the
 * items come from the API preview (the same arithmetic as the save), so what is shown is what is saved.
 * One key per open form: a double click or a retry after a network error can never add stock twice.
 */
export function ReceiveGoodsModal({
  today,
  onClose,
  onSaved,
}: {
  /** The hospital's business day as the stock API says it (never the device's date). */
  today?: string;
  onClose: () => void;
  onSaved: (result: ReceiptResult) => void;
}) {
  const [supplier, setSupplier] = useState<SupplierRow | null>(null);
  const [invoice, setInvoice] = useState('');
  const [receivedOn, setReceivedOn] = useState(() => today ?? hospitalTodayIso());
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<LineDraft[]>(() => [newLine()]);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = useRef(newIdempotencyKey());
  const busy = useRef(false);

  const checked = useMemo(() => checkLines(lines), [lines]);
  const rows = useMemo(() => sentLineRows(lines), [lines]);

  // The preview asks the API for the arithmetic after a short pause in typing.
  useEffect(() => {
    if (!checked.ok) {
      setPreview(null);
      setPreviewError(null);
      setPreviewing(false);
      return;
    }
    const controller = new AbortController();
    setPreviewing(true);
    const timer = setTimeout(() => {
      void previewReceipt(checked.lines, controller.signal).then((result) => {
        if (controller.signal.aborted) return;
        setPreviewing(false);
        if (result.ok) {
          setPreview(result.data);
          setPreviewError(null);
        } else {
          setPreview(null);
          setPreviewError(stockErrorMessage(result, rows));
        }
      });
    }, staffScreenConfig.searchDebounceMs);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [checked, rows]);

  const setLine = (index: number, patch: Partial<LineDraft>) => {
    setLines((all) => all.map((l, i) => (i === index ? { ...l, ...patch } : l)));
    setError(null);
  };

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    if (!supplier) {
      setError(copy.needSupplier);
      return;
    }
    if (!checked.ok) {
      if (checked.reason === 'none' || checked.reason === 'incomplete') {
        setError(
          checked.lineNo ? copy.badLine.replace('{n}', String(checked.lineNo)) : copy.needLines,
        );
      } else if (checked.reason === 'money') {
        setError(copy.badMoney.replace('{n}', String(checked.lineNo ?? 1)));
      } else {
        setError(copy.badLine.replace('{n}', String(checked.lineNo ?? 1)));
      }
      return;
    }
    busy.current = true;
    setSaving(true);
    setError(null);
    const result = await saveReceipt({
      supplierId: supplier.id,
      supplierInvoiceNo: invoice.trim(),
      receivedDate: receivedOn,
      ...(note.trim() ? { note: note.trim() } : {}),
      idempotencyKey: key.current,
      lines: checked.lines,
    });
    busy.current = false;
    setSaving(false);
    if (!result.ok) {
      setError(stockErrorMessage(result, rows));
      return;
    }
    onSaved(result.data);
  }

  const searchMedicines = async (q: string): Promise<PickedMedicine[]> => {
    const result = await listMedicines({
      q,
      active: 'true',
      schedule: '',
      branchEnabled: '',
      branchId: '',
      page: 1,
    });
    return result.ok
      ? result.data.items.map((m) => ({
          id: m.id,
          code: m.code,
          name: m.name,
          active: m.active,
          unit: m.unit,
          packUnit: m.packUnit,
          packsPerBox: m.packsPerBox,
          unitsPerPack: m.unitsPerPack,
        }))
      : [];
  };

  const searchSuppliers = async (q: string): Promise<SupplierRow[]> => {
    const result = await listSuppliers({ q, active: 'true', page: 1 });
    return result.ok ? result.data.items : [];
  };

  return (
    <Modal
      wide
      title={copy.title}
      onClose={onClose}
      form
      footer={
        <>
          <Button type="button" variant="outline" disabled={saving} onClick={onClose}>
            {copy.cancel}
          </Button>
          <Button type="submit" form="ph-receive-form" disabled={saving} className="touch-target">
            {saving ? copy.saving : copy.save}
          </Button>
        </>
      }
    >
      <form
        id="ph-receive-form"
        className="section-stack"
        noValidate
        onSubmit={(event) => void onSubmit(event)}
      >
        <p className="type-small text-muted-foreground">{copy.intro}</p>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <fieldset disabled={saving} className="section-stack">
          <div className="form-grid ph-receive-head">
            {supplier ? (
              <div className="flex flex-col gap-[var(--space-1)]">
                <span className="type-label">{copy.supplier}</span>
                <span className="type-label-strong">
                  {copy.supplierChosen.replace('{name}', supplier.name)}
                </span>
                <Button type="button" variant="outline" size="sm" onClick={() => setSupplier(null)}>
                  {copy.supplierChange}
                </Button>
              </div>
            ) : (
              <StockPicker<SupplierRow>
                label={copy.supplierSearch}
                placeholder={copy.supplierPlaceholder}
                noneText={copy.supplierNone}
                search={searchSuppliers}
                render={(s) => (
                  <>
                    <span className="type-label-strong">{s.name}</span>{' '}
                    <span className="type-small text-muted-foreground">{s.code}</span>
                  </>
                )}
                onPick={(s) => {
                  setSupplier(s);
                  setError(null);
                }}
              />
            )}
            <InputField
              label={copy.invoice}
              hint={copy.invoiceHint}
              value={invoice}
              maxLength={60}
              onChange={(event) => {
                setInvoice(event.target.value);
                setError(null);
              }}
            />
            <InputField
              label={copy.receivedOn}
              type="date"
              value={receivedOn}
              // the preview's day is newer than the page's when the form stays open over midnight
              max={preview?.today ?? today ?? hospitalTodayIso()}
              onChange={(event) => setReceivedOn(event.target.value)}
            />
          </div>

          <h3 className="type-label-strong">{copy.itemsTitle}</h3>
          {lines.map((line, index) => (
            <LineEditor
              key={line.key}
              index={index}
              line={line}
              canRemove={lines.length > 1}
              searchMedicines={searchMedicines}
              onChange={(patch) => setLine(index, patch)}
              onPick={(medicine) => {
                setLines((all) => all.map((l, i) => (i === index ? withMedicine(l, medicine) : l)));
                setError(null);
              }}
              onRemove={() => setLines((all) => all.filter((_, i) => i !== index))}
              summary={
                preview && checked.ok
                  ? (() => {
                      const at = rows.indexOf(index);
                      const p = at >= 0 ? preview.lines[at] : undefined;
                      return p ? { p } : null;
                    })()
                  : null
              }
            />
          ))}
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setLines((all) => [...all, newLine()])}
            >
              {copy.addLine}
            </Button>
          </div>

          <TextareaField
            label={copy.note}
            value={note}
            maxLength={300}
            rows={2}
            onChange={(event) => setNote(event.target.value)}
          />
        </fieldset>

        <div aria-live="polite" className="flex flex-col gap-[var(--space-1)]">
          {previewing ? (
            <p className="type-small text-muted-foreground">{copy.previewing}</p>
          ) : null}
          {previewError ? <Alert tone="danger">{previewError}</Alert> : null}
          {preview && !previewError ? (
            <p className="type-label-strong">
              {copy.total}: {formatPaise(preview.totalPaise)}
            </p>
          ) : null}
        </div>
      </form>
    </Modal>
  );
}

function LineEditor({
  index,
  line,
  canRemove,
  searchMedicines,
  onChange,
  onPick,
  onRemove,
  summary,
}: {
  index: number;
  line: LineDraft;
  canRemove: boolean;
  searchMedicines: (q: string) => Promise<PickedMedicine[]>;
  onChange: (patch: Partial<LineDraft>) => void;
  onPick: (medicine: PickedMedicine) => void;
  onRemove: () => void;
  summary: { p: PreviewResponse['lines'][number] } | null;
}) {
  const n = String(index + 1);
  const m = line.medicine;
  const unitWordNow = m ? entryUnitWord(line.enteredUnit, m) : '';
  const warnings = summary
    ? (Object.entries(summary.p.warnings) as [string, boolean][])
        .filter(([, on]) => on)
        .map(([code]) => copy.warnings[code] ?? code)
    : [];

  return (
    <section
      aria-label={copy.itemN.replace('{n}', n)}
      className="flex flex-col gap-[var(--space-3)] rounded-[var(--radius-control)] border border-border bg-accent p-[var(--space-3)]"
    >
      <div className="flex items-center justify-between gap-[var(--space-3)]">
        <h4 className="type-label-strong">{copy.itemN.replace('{n}', n)}</h4>
        {canRemove ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={copy.removeLine.replace('{n}', n)}
            onClick={onRemove}
          >
            ✕
          </Button>
        ) : null}
      </div>

      {m ? (
        <div className="flex flex-wrap items-center gap-[var(--space-3)]">
          <span className="type-label-strong">{m.name}</span>
          <span className="type-small text-muted-foreground">
            {m.code} ·{' '}
            {copy.medicinePack
              .replace('{pack}', packWord(m.packUnit))
              .replace('{n}', String(m.unitsPerPack))
              .replace(
                '{box}',
                m.packsPerBox ? copy.medicineBox.replace('{n}', String(m.packsPerBox)) : '',
              )}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onChange({ medicine: null })}
          >
            {copy.medicineChange}
          </Button>
        </div>
      ) : (
        <StockPicker<PickedMedicine>
          label={`${copy.medicineSearch} (${copy.itemN.replace('{n}', n)})`}
          placeholder={copy.medicinePlaceholder}
          noneText={copy.medicineNone}
          search={searchMedicines}
          render={(item) => (
            <>
              <span className="type-label-strong">{item.name}</span>{' '}
              <span className="type-small text-muted-foreground">{item.code}</span>
            </>
          )}
          onPick={onPick}
        />
      )}

      <div className="form-grid">
        <InputField
          label={copy.batch}
          value={line.batchNumber}
          maxLength={40}
          onChange={(event) => onChange({ batchNumber: event.target.value })}
        />
        <InputField
          label={copy.expiry}
          hint={copy.expiryHint}
          placeholder={copy.expiryPlaceholder}
          value={line.expiry}
          maxLength={10}
          onChange={(event) => onChange({ expiry: event.target.value })}
        />
        <SelectField
          label={copy.receivedAs}
          value={line.enteredUnit}
          onChange={(event) =>
            onChange({ enteredUnit: event.target.value as LineDraft['enteredUnit'] })
          }
        >
          {(m ? entryUnitsFor(m) : (['PACK', 'UNIT'] as const)).map((level) => (
            <option key={level} value={level}>
              {m ? entryUnitWord(level, m) : (staffCopy.pharmacy.stock.entryUnits[level] ?? level)}
            </option>
          ))}
        </SelectField>
        <InputField
          label={copy.quantity}
          inputMode="numeric"
          value={line.quantity}
          maxLength={7}
          onChange={(event) => onChange({ quantity: event.target.value })}
        />
        <InputField
          label={copy.free}
          inputMode="numeric"
          value={line.free}
          maxLength={7}
          onChange={(event) => onChange({ free: event.target.value })}
        />
        <InputField
          label={copy.price.replace('{unit}', unitWordNow || staffCopy.pharmacy.stock.packDefault)}
          inputMode="decimal"
          value={line.price}
          maxLength={14}
          onChange={(event) => onChange({ price: event.target.value })}
        />
        <InputField
          label={copy.mrp}
          inputMode="decimal"
          value={line.mrp}
          maxLength={14}
          onChange={(event) => onChange({ mrp: event.target.value })}
        />
      </div>

      {summary && m ? (
        <div className="flex flex-col gap-[var(--space-1)]">
          <p className="type-small">
            {copy.lineSummary
              .replace('{units}', breakdownText(summary.p.breakdown, m))
              .replace('{cost}', formatPaise(summary.p.costPerPackPaise))
              .replace('{total}', formatPaise(summary.p.lineTotalPaise))}
          </p>
          {(summary.p.negativeUnits ?? 0) > 0 ? (
            <Alert tone="info">
              <span data-testid="receive-negative-info">
                {(summary.p.negativeCleared ?? 0) >= (summary.p.negativeUnits ?? 0)
                  ? copy.negativeInfo
                      .replace('{name}', m.name)
                      .replaceAll('{owed}', String(summary.p.negativeUnits))
                      .replace('{after}', String(summary.p.unitsAfterOffset ?? 0))
                  : copy.negativeInfoPartly
                      .replace('{name}', m.name)
                      .replaceAll('{owed}', String(summary.p.negativeUnits))
                      .replace('{cleared}', String(summary.p.negativeCleared ?? 0))
                      .replace(
                        '{left}',
                        String((summary.p.negativeUnits ?? 0) - (summary.p.negativeCleared ?? 0)),
                      )
                      .replace('{after}', String(summary.p.unitsAfterOffset ?? 0))}
              </span>
            </Alert>
          ) : null}
          {warnings.map((w) => (
            <Alert key={w} tone="warning">
              {w}
            </Alert>
          ))}
        </div>
      ) : null}
    </section>
  );
}
