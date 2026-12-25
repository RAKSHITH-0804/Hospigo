import Link from 'next/link';
import type { ReactNode } from 'react';

/**
 * Small charts drawn from theme tokens only (no chart library, no fixed colours). The bars and
 * points are real elements that grow with the card (not a stretched picture), and each can be a
 * link: a bar for a day opens the report of that day.
 */

const W = 100;
const H = 40;

/** One bar or point: a link when it leads somewhere; the hover tip (data-tip) says the full day and value. */
function Wrap({ href, title, children }: { href?: string; title: string; children: ReactNode }) {
  return href ? (
    <Link href={href} aria-label={title} data-tip={title} className="chart-hit">
      {children}
    </Link>
  ) : (
    <span data-tip={title} className="chart-hit">
      {children}
    </span>
  );
}

export function BarChart({
  values,
  labels,
  label,
  hrefs,
  titles,
  valueLabels,
  tipValues,
}: {
  values: number[];
  labels: string[];
  label: string;
  /** Where each bar leads (same order as the values); a bar without one is not a link. */
  hrefs?: Array<string | undefined>;
  /** The full words of each bar for the hover tip (the label under it is short). */
  titles?: string[];
  /** The value written above each bar (same order as the values). */
  valueLabels?: string[];
  /** The value in the hover tip (the full words, for example the exact rupees). */
  tipValues?: string[];
}) {
  const max = Math.max(1, ...values);
  return (
    <div
      className="chart-bars"
      data-dense={values.length > 10 ? 'true' : undefined}
      role="img"
      aria-label={label}
      style={{ gridTemplateColumns: `repeat(${values.length}, minmax(0, 1fr))` }}
    >
      {values.map((v, i) => (
        <Wrap
          key={labels[i] ?? i}
          href={hrefs?.[i]}
          title={`${titles?.[i] ?? labels[i]}: ${tipValues?.[i] ?? v}`}
        >
          <span className="chart-bar-track">
            <span className="chart-bar-fill" style={{ height: `${(v / max) * 100}%` }}>
              {valueLabels ? <span className="chart-bar-value">{valueLabels[i]}</span> : null}
            </span>
          </span>
          <span className="chart-bar-label">{labels[i]}</span>
        </Wrap>
      ))}
    </div>
  );
}

export function LineChart({
  values,
  labels,
  label,
  hrefs,
  titles,
  valueLabels,
  tipValues,
}: {
  values: number[];
  labels: string[];
  label: string;
  hrefs?: Array<string | undefined>;
  titles?: string[];
  /** The value written at the highest point and at the last point (same order as the values). */
  valueLabels?: string[];
  /** The value in the hover tip (the full words, for example the exact rupees). */
  tipValues?: string[];
}) {
  const max = Math.max(1, ...values);
  const peak = values.indexOf(Math.max(...values));
  const step = W / Math.max(1, values.length - 1);
  // a value below zero is drawn on the baseline (the card clips anything lower); its words keep the real number
  const drawn = values.map((v) => Math.max(0, v));
  const pts = drawn.map((v, i) => `${i * step},${H - 2 - (v / max) * (H - 6)}`);
  return (
    <div className="chart-line-box" role="img" aria-label={label}>
      <svg viewBox={`0 0 ${W} ${H}`} className="chart-svg" preserveAspectRatio="none" aria-hidden>
        <polyline points={pts.join(' ')} className="chart-line" vectorEffect="non-scaling-stroke" />
      </svg>
      <div
        className="chart-line-hits"
        data-dense={values.length > 10 ? 'true' : undefined}
        style={{ gridTemplateColumns: `repeat(${values.length}, minmax(0, 1fr))` }}
      >
        {drawn.map((v, i) => (
          <Wrap
            key={labels[i] ?? i}
            href={hrefs?.[i]}
            title={`${titles?.[i] ?? labels[i]}: ${tipValues?.[i] ?? values[i]}`}
          >
            <span
              className="chart-dot-point"
              style={{ bottom: `${((H - 2 - (H - 2 - (v / max) * (H - 6))) / H) * 100}%` }}
            />
            {valueLabels && (i === peak || i === values.length - 1) ? (
              <span
                className="chart-point-value"
                style={{ bottom: `${(((v / max) * (H - 6) + 2) / H) * 100 + 6}%` }}
              >
                {valueLabels[i]}
              </span>
            ) : null}
            <span className="chart-bar-label">{labels[i]}</span>
          </Wrap>
        ))}
      </div>
    </div>
  );
}

const SLICE_CLASSES = ['chart-s1', 'chart-s2', 'chart-s3', 'chart-s4', 'chart-s5'];

export function Donut({
  slices,
  label,
  centre,
}: {
  slices: Array<{ name: string; value: number; href?: string }>;
  label: string;
  centre?: ReactNode;
}) {
  const total = slices.reduce((s, x) => s + x.value, 0) || 1;
  const R = 15.9155;
  let offset = 25;
  return (
    <svg viewBox="0 0 42 42" className="chart-donut" role="img" aria-label={label}>
      <circle cx="21" cy="21" r={R} className="chart-track" fill="none" />
      {slices.map((s, i) => {
        const part = (s.value / total) * 100;
        const circle = (
          <circle
            cx="21"
            cy="21"
            r={R}
            fill="none"
            className={SLICE_CLASSES[i % SLICE_CLASSES.length]}
            strokeDasharray={`${part} ${100 - part}`}
            strokeDashoffset={offset}
          >
            <title>{s.name}</title>
          </circle>
        );
        offset -= part;
        return s.href ? (
          <a key={s.name} href={s.href} className="chart-slice-link">
            {circle}
          </a>
        ) : (
          <g key={s.name}>{circle}</g>
        );
      })}
      {centre}
    </svg>
  );
}

export const sliceClass = (i: number) => SLICE_CLASSES[i % SLICE_CLASSES.length]!;
