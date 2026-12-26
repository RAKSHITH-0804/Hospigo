import { inkBounds, inkLineHeight, strokePath, type InkDoc } from '@/lib/opd/ink';

/**
 * The pen writing of one block, drawn from its strokes (a picture made on the spot, never a stored image). It scales to
 * the width it is given, keeps the line the same thickness, and ends at the last line that holds writing (nothing below
 * is cut off). `slice` draws one piece of it, for printing.
 * Used in the notes block and on the printouts ("printed exactly as written").
 */
export function InkSvg({
  doc,
  label,
  className,
  ruled = false,
  slice,
}: {
  doc: InkDoc;
  /** Spoken text for screen readers, for example "Handwritten diagnosis". */
  label: string;
  className?: string;
  /** Draw the ruled lines behind the writing (the notes block does; the printouts do not). */
  ruled?: boolean;
  /** Only this part of the page (page units). A piece that does not start the block is hidden from screen readers. */
  slice?: { top: number; bottom: number };
}) {
  const lineH = inkLineHeight(doc);
  const { bottom } = inkBounds(doc);
  const lines = Math.max(Math.round(bottom / lineH), 1);
  const view = slice ?? { top: 0, bottom };
  const strokes = slice
    ? doc.strokes.filter(
        (s) =>
          s.pts.some((p) => p[1] >= view.top - lineH) &&
          s.pts.some((p) => p[1] <= view.bottom + lineH),
      )
    : doc.strokes;
  return (
    <svg
      viewBox={`0 ${view.top} ${doc.width} ${view.bottom - view.top}`}
      className={className}
      role={view.top === 0 ? 'img' : undefined}
      aria-label={view.top === 0 ? label : undefined}
      aria-hidden={view.top === 0 ? undefined : true}
      preserveAspectRatio="xMinYMin meet"
    >
      {ruled
        ? Array.from({ length: lines }, (_, i) => (
            <line
              key={i}
              x1={0}
              x2={doc.width}
              y1={(i + 1) * lineH}
              y2={(i + 1) * lineH}
              className="ink-rule"
            />
          ))
        : null}
      {strokes.map((stroke, index) => (
        <path key={index} d={strokePath(stroke.pts)} className="ink-stroke" />
      ))}
    </svg>
  );
}
