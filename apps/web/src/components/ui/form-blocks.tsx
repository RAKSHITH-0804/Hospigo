'use client';

import { useId, useRef, type CSSProperties, type ChangeEvent, type ReactNode } from 'react';
import { CardHeading } from '@/components/settings/page-title';
import { FieldShell } from '@/components/ui/field';
import { staffCopy } from '@/config/staff-copy';
import { cn } from '@/lib/utils';

/**
 * Shared form building blocks, so every screen lays out the same way:
 *   FormCard   a white card with the standard padding and border (forms never float on the page background);
 *   FormGrid   fields on a column grid (equal columns, one gap, wraps on a narrow screen);
 *   CheckField a checkbox or switch on the SAME line as its label, the help text under the label;
 *   ItemGrid   row-like data entry as a table-like grid: headings ONCE at the top, one row per item, aligned columns;
 *   FileField  a field box with a button and the file name instead of the raw browser file chooser;
 *   FormActions buttons in one row at one height.
 * Field heights, label style and spacing come from InputField/SelectField; the card sets the control height.
 */

export function FormCard({
  title,
  description,
  actions,
  children,
  className,
  testId,
}: {
  title?: string;
  description?: string;
  /** At the right of the header (a Show help button, a switch). */
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  testId?: string;
}) {
  const titleId = useId();
  return (
    <section
      className={cn('form-card', className)}
      aria-labelledby={title ? titleId : undefined}
      data-testid={testId}
    >
      {title || actions ? (
        <div className="form-card-head">
          <div>
            {title ? (
              <CardHeading id={titleId} className="type-section-title">
                {title}
              </CardHeading>
            ) : null}
            {description ? <p className="type-small text-muted-foreground">{description}</p> : null}
          </div>
          {actions}
        </div>
      ) : null}
      {children}
    </section>
  );
}

/** Fields on a column grid. A child with className "form-span" takes the whole row. */
export function FormGrid({
  children,
  minColumn,
  columns,
  className,
}: {
  children: ReactNode;
  /** The narrowest a column may get before the grid wraps (a CSS length, for example "12rem"). */
  minColumn?: string;
  /** A fixed twelve-column grid: each field sits in a `FieldSpan`. */
  columns?: 12;
  className?: string;
}) {
  const grid = (
    <div
      className={cn('form-grid', columns === 12 && 'form-grid-12', className)}
      style={minColumn ? ({ '--form-col-min': minColumn } as CSSProperties) : undefined}
    >
      {children}
    </div>
  );
  return columns === 12 ? <div className="form-grid-12-wrap">{grid}</div> : grid;
}

/** One part of a form card: a heading with an icon, then its fields; a line between parts. */
export function FormSection({
  title,
  icon,
  children,
  className,
}: {
  title: string;
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const titleId = useId();
  return (
    <section className={cn('ui-form-section', className)} aria-labelledby={titleId}>
      <h2 id={titleId} className="ui-form-section-title">
        {icon}
        {title}
      </h2>
      {children}
    </section>
  );
}

/** A field of a twelve-column grid (`<FormGrid columns={12}>`): how many columns it takes. */
export function FieldSpan({ span, children }: { span: number; children: ReactNode }) {
  return (
    <div className="ui-field-span" style={{ '--span': span } as CSSProperties}>
      {children}
    </div>
  );
}

/** A checkbox or switch on the same line as its label, with the help text under the label. */
export function CheckField({
  label,
  help,
  children,
  className,
}: {
  label: string;
  help?: string;
  /** The control (a Checkbox, a Switch or a bare input); it is placed before the label on the same line. */
  children: ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={cn('check-field', className)}>
      <div className="check-field-line">
        {children}
        <span id={id} className="type-label-strong">
          {label}
        </span>
      </div>
      {help ? <p className="type-small text-muted-foreground check-field-help">{help}</p> : null}
    </div>
  );
}

export type ItemColumn = {
  id: string;
  label: string;
  /** A CSS grid track, for example "minmax(12rem, 2fr)" or "7rem". Default: equal columns. */
  width?: string;
  align?: 'start' | 'end' | 'center';
  /** The heading is read by screen readers only (a column of Remove buttons). */
  hiddenLabel?: boolean;
};

/**
 * Row-like data entry as a grid: the column headings ONCE at the top, then one ItemRow per item, the columns aligned across
 * rows. On a phone every row becomes a small block and each cell shows its own heading.
 */
export function ItemGrid({
  columns,
  children,
  label,
  className,
}: {
  columns: readonly ItemColumn[];
  children: ReactNode;
  label: string;
  className?: string;
}) {
  const template = columns.map((c) => c.width ?? 'minmax(0, 1fr)').join(' ');
  return (
    <div
      role="table"
      aria-label={label}
      className={cn('item-grid', className)}
      style={{ '--item-cols': template } as CSSProperties}
      // many columns need a wider box before they sit side by side (form-blocks.css)
      data-wide={columns.length > 6 || undefined}
    >
      <div role="row" className="item-grid-head">
        {columns.map((c) => (
          <div
            key={c.id}
            role="columnheader"
            className={cn('item-head-cell', c.hiddenLabel && 'visually-hidden')}
            data-align={c.align}
          >
            {c.label}
          </div>
        ))}
      </div>
      {children}
    </div>
  );
}

export function ItemRow({
  children,
  className,
  testId,
}: {
  children: ReactNode;
  className?: string;
  testId?: string;
}) {
  return (
    <div role="row" className={cn('item-row', className)} data-testid={testId}>
      {children}
    </div>
  );
}

/** One cell of an ItemRow; `label` is the heading shown on a phone. */
export function ItemCell({
  label,
  align,
  children,
  className,
}: {
  label: string;
  align?: 'start' | 'end' | 'center';
  children: ReactNode;
  className?: string;
}) {
  return (
    <div role="cell" className={cn('item-cell', className)} data-label={label} data-align={align}>
      {children}
    </div>
  );
}

/**
 * A file chooser that looks like the other fields: the same label, hint and box as InputField and SelectField; inside the box
 * the button at the left and the chosen file name (or "no file chosen"), which wraps and is never cut. The real input stays
 * in the page (label, keyboard, form and test uploads work); it is only not drawn.
 */
export function FileField({
  label,
  accept,
  file,
  onChange,
  inputKey,
  disabled,
  required,
  hint,
  error,
}: {
  label: string;
  accept?: string;
  file: File | null;
  onChange: (file: File | null) => void;
  /** Change it to reset the chooser after an upload. */
  inputKey?: number | string;
  disabled?: boolean;
  required?: boolean;
  hint?: string;
  error?: string;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const copy = staffCopy.pharmacy.form;
  return (
    <FieldShell label={label} htmlFor={id} required={required} hint={hint} error={error}>
      <div className="file-field-row">
        <input
          key={inputKey}
          ref={input}
          id={id}
          type="file"
          className="file-field-input"
          accept={accept}
          disabled={disabled}
          aria-required={required ? true : undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
          onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(e.target.files?.[0] ?? null)}
        />
        {/* for the mouse and a finger only: the keyboard and screen readers use the input itself */}
        <button
          type="button"
          className="file-field-button"
          tabIndex={-1}
          aria-hidden="true"
          disabled={disabled}
          onClick={() => input.current?.click()}
        >
          {copy.chooseFile}
        </button>
        <span className="type-small text-muted-foreground file-field-name break-all">
          {file ? file.name : copy.noFile}
        </span>
      </div>
    </FieldShell>
  );
}

/**
 * Buttons in one row, one height, aligned to the same baseline; `end` puts them at the right (the footer of a window).
 * `footer` is the foot of a form card: a line above, buttons at the right, `info` (a small box) at the left.
 */
export function FormActions({
  children,
  end,
  footer,
  info,
  className,
}: {
  children: ReactNode;
  end?: boolean;
  footer?: boolean;
  info?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'form-actions',
        (end || footer) && 'form-actions-end',
        footer && 'form-actions-footer',
        className,
      )}
    >
      {info ? <div className="form-actions-info">{info}</div> : null}
      {children}
    </div>
  );
}
