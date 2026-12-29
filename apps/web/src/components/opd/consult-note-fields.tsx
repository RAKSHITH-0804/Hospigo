import { Pencil, User } from 'lucide-react';
import { InkSvg } from '@/components/opd/ink-svg';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { staffCopy } from '@/config/staff-copy';
import { addDays, hospitalTodayIso } from '@/lib/dates/calendar';
import { fill } from '@/lib/opd/clinical-format';
import { hasWriting, type InkColumn, type InkFieldView, type InkViewMap } from '@/lib/opd/ink';
import type { NoteDraft } from '@/lib/opd/note-draft';
import { EMPTY_VALUE, formatDateOnly } from '@/lib/patients/format';

const copy = staffCopy.opd.clinical.consult;

const BLOCKS: ReadonlyArray<{ column: InkColumn; label: string }> = [
  { column: 'complaints', label: copy.complaints },
  { column: 'diagnosis', label: copy.diagnosis },
  { column: 'advice', label: copy.advice },
];

export type NoteMode = 'type' | 'pen';

type BlockProps = {
  column: InkColumn;
  label: string;
  value: string;
  ink: InkFieldView | undefined;
  mode: NoteMode;
  readOnly: boolean;
  onText: (text: string) => void;
  onWrite: (column: InkColumn) => void;
  onConvertAgain: (column: InkColumn) => void;
};

/** The words under a handwritten block: Converting, or why there is no converted text yet. */
function convertState(ink: InkFieldView): string | null {
  switch (ink.status) {
    case 'PENDING':
      return copy.converting;
    case 'FAILED':
      return copy.convertFailed;
    case 'NONE':
      return copy.convertOff;
    default:
      return null;
  }
}

function NoteBlock({
  column,
  label,
  value,
  ink,
  mode,
  readOnly,
  onText,
  onWrite,
  onConvertAgain,
}: BlockProps) {
  const penFilled = ink?.source === 'PEN' && hasWriting(ink.strokes);
  const state = penFilled && ink ? convertState(ink) : null;
  const head = (
    <div className="note-block-head">
      <p className="type-label text-muted-foreground">{label}</p>
      {penFilled ? <span className="note-chip">{copy.penChip}</span> : null}
    </div>
  );

  if (readOnly) {
    return (
      <div className="note-block" data-testid={`note-${column}`}>
        {head}
        <div className="note-box">
          {penFilled && ink?.strokes ? (
            <div className="ink-scroll" tabIndex={0}>
              <InkSvg
                doc={ink.strokes}
                className="note-ink"
                ruled
                label={fill(copy.handwritingAlt, { field: label.toLowerCase() })}
              />
            </div>
          ) : null}
          {penFilled ? (
            <div className="note-converted">
              <p className="note-converted-label">{copy.convertedTextLocked}</p>
              <p className="note-text">{value.trim() === '' ? EMPTY_VALUE : value}</p>
            </div>
          ) : (
            <p className="note-text">{value.trim() === '' ? EMPTY_VALUE : value}</p>
          )}
        </div>
      </div>
    );
  }

  if (penFilled && ink?.strokes) {
    return (
      <div className="note-block" data-testid={`note-${column}`}>
        {head}
        <div className="note-box">
          <div className="ink-scroll" tabIndex={0}>
            <InkSvg
              doc={ink.strokes}
              className="note-ink"
              ruled
              label={fill(copy.handwritingAlt, { field: label.toLowerCase() })}
            />
          </div>
          <div className="note-converted">
            <p className="note-converted-label">{copy.convertedText}</p>
            {state ? (
              <p role="status" className="type-small text-muted-foreground">
                {state}
              </p>
            ) : null}
            <textarea
              aria-label={`${label}: ${copy.convertedText}`}
              value={value}
              onChange={(e) => onText(e.target.value)}
            />
          </div>
        </div>
        <div className="note-actions">
          <Button
            type="button"
            variant="outline"
            className="touch-target"
            onClick={() => onWrite(column)}
          >
            <Pencil aria-hidden="true" className="size-4" />
            {copy.writeAgain}
          </Button>
          {ink.status === 'FAILED' || ink.status === 'NONE' ? (
            <Button
              type="button"
              variant="outline"
              className="touch-target"
              onClick={() => onConvertAgain(column)}
            >
              {copy.convertAgain}
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  // typed block. In Pen mode an empty block is a place to tap and write.
  if (mode === 'pen' && value.trim() === '') {
    return (
      <div className="note-block" data-testid={`note-${column}`}>
        {head}
        <button type="button" className="note-tap" onClick={() => onWrite(column)}>
          <Pencil aria-hidden="true" className="size-5" />
          {copy.tapToWrite}
        </button>
      </div>
    );
  }
  return (
    <div className="note-block" data-testid={`note-${column}`}>
      {head}
      <div className="note-box">
        <textarea aria-label={label} value={value} onChange={(e) => onText(e.target.value)} />
      </div>
      {mode === 'pen' ? (
        <div className="note-actions">
          <Button
            type="button"
            variant="outline"
            className="touch-target"
            onClick={() => onWrite(column)}
          >
            <Pencil aria-hidden="true" className="size-4" />
            {copy.writeWithPen}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** "in 14 days" under a locked follow-up date. */
function followUpHint(date: string): string {
  const today = hospitalTodayIso();
  if (date === today) {
    return copy.followUpToday;
  }
  const days = Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000);
  return days > 0 ? fill(copy.followUpIn, { days }) : copy.followUpPast;
}

/**
 * The notes of a consultation in two parts: `findings` (reception's line, Symptoms, Diagnosis) and `advice` (Advice,
 * the follow-up date and its quick chips). Each block remembers how it was filled (typed or pen); a doctor can mix them in one note. The same layout is
 * kept, locked, once the consultation is completed.
 */
export function ConsultNoteFields({
  part,
  note,
  onChange,
  readOnly,
  mode,
  ink,
  onWrite,
  onConvertAgain,
  calendar,
  receptionLine,
}: {
  part: 'findings' | 'advice';
  note: NoteDraft;
  onChange: (patch: Partial<NoteDraft>) => void;
  readOnly: boolean;
  mode: NoteMode;
  ink: InkViewMap;
  onWrite: (column: InkColumn) => void;
  onConvertAgain: (column: InkColumn) => void;
  calendar: { weekStart: number; quickDays: readonly number[]; minDate: string };
  /** What reception wrote, as "<name>: <text>" (read-only), or null when nothing was entered. */
  receptionLine?: string | null;
}) {
  const quick = [
    { days: 7, label: fill(copy.quickDays, { days: 7 }) },
    { days: 14, label: fill(copy.quickDays, { days: 14 }) },
    { days: 30, label: copy.quickMonth },
  ];
  return (
    <div className="consult-notes">
      {receptionLine && part === 'findings' ? (
        <p className="reception-strip" data-testid="reception-strip">
          <User aria-hidden="true" className="size-4 shrink-0" />
          <span>
            <strong>{copy.receptionNoted}</strong> · {receptionLine}
          </span>
        </p>
      ) : null}
      <div className="notes-row">
        {BLOCKS.filter((b) => (b.column === 'advice') === (part === 'advice')).map((b) => (
          <NoteBlock
            key={b.column}
            column={b.column}
            label={b.label}
            value={note[b.column]}
            ink={ink[b.column]}
            mode={mode}
            readOnly={readOnly}
            onText={(text) => onChange({ [b.column]: text })}
            onWrite={onWrite}
            onConvertAgain={onConvertAgain}
          />
        ))}
        {part === 'advice' ? (
          <div className="notes-followup" data-testid="note-followUp">
            {readOnly ? (
              <>
                <p className="type-label text-muted-foreground">{copy.followUpDate}</p>
                {note.followUpDate ? (
                  <>
                    <p className="followup-locked">{formatDateOnly(note.followUpDate)}</p>
                    <p className="type-small text-muted-foreground">
                      {followUpHint(note.followUpDate)}
                    </p>
                  </>
                ) : (
                  <p className="followup-locked">{EMPTY_VALUE}</p>
                )}
              </>
            ) : (
              <>
                <DatePicker
                  label={copy.followUpDate}
                  value={note.followUpDate}
                  min={calendar.minDate}
                  weekStart={calendar.weekStart}
                  quickDays={calendar.quickDays}
                  onChange={(iso) => onChange({ followUpDate: iso })}
                />
                <div className="followup-chips">
                  {quick.map((q) => (
                    <button
                      key={q.days}
                      type="button"
                      className="followup-chip"
                      onClick={() =>
                        onChange({ followUpDate: addDays(hospitalTodayIso(), q.days) })
                      }
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
