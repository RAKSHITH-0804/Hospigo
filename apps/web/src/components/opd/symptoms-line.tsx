'use client';

import { useState } from 'react';
import { ReceptionSymptomsEditor } from '@/components/opd/reception-symptoms-editor';
import { staffCopy } from '@/config/staff-copy';

const copy = staffCopy.opd.symptoms;

/**
 * The symptoms line of a visit. For a WAITING visit, when the person may bill (opd.visits.create), an "Edit symptoms"
 * action opens the small inline editor in place (no page). Once the doctor starts, the API refuses a change and the
 * editor says so; the action is not offered for visits that are not waiting.
 */
export function SymptomsLine({
  visitId,
  initial,
  editable,
  onEdit,
}: {
  visitId: string;
  initial: string | null;
  editable: boolean;
  /** When given, the list opens the editor itself (on a line of its own under the row). */
  onEdit?: () => void;
}) {
  const [text, setText] = useState(initial);
  const [editing, setEditing] = useState(false);

  if (editing) {
    return (
      <ReceptionSymptomsEditor
        visitId={visitId}
        initial={text}
        hideLabel
        onSaved={(saved) => {
          setText(saved);
          setEditing(false);
        }}
        onCancel={() => setEditing(false)}
      />
    );
  }
  if (!text && !editable) {
    return null;
  }
  return (
    <div
      className="flex flex-wrap items-baseline gap-x-[var(--space-2)]"
      data-testid="symptoms-line"
    >
      {text ? <span className="type-small text-muted-foreground note-text">{text}</span> : null}
      {editable ? (
        <button
          type="button"
          className="type-small text-primary underline-offset-4 hover:underline"
          onClick={onEdit ?? (() => setEditing(true))}
        >
          {copy.edit}
        </button>
      ) : null}
    </div>
  );
}
