import { penConfig } from '@/config/pen';
import { inkBounds, strokePath, type InkDoc } from '@/lib/opd/ink';

/**
 * The pen writing of one block, drawn from its strokes (a picture made on the spot, never a stored image). It scales to
 * the width it is given, keeps the line the same thickness, and is cut to the lines that hold writing.
 * Used in the notes block and on the printouts ("printed exactly as written").
 */
export function InkSvg({
  doc,
  label,
  className,
  ruled = false,
}: {
  doc: InkDoc;
  /** Spoken text for screen readers, for example "Handwritten diagnosis". */
  label: string;
  className?: string;
  /** Draw the ruled lines behind the writing (the notes block does; the printouts do not). */
  ruled?: boolean;
}) {
  const lineH = doc.lineHeight ?? penConfig.lineHeightPx;
  const { bottom } = inkBounds(doc);
  const lines = Math.max(Math.round(bottom / lineH), 1);
  return (
    <svg
      viewBox={`0 0 ${doc.width} ${bottom}`}
      className={className}
      role="img"
      aria-label={label}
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
      {doc.strokes.map((stroke, index) => (
        <path key={index} d={strokePath(stroke.pts)} className="ink-stroke" />
      ))}
    </svg>
  );
}
