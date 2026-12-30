import Link from 'next/link';
import { useId, type ReactNode } from 'react';

/**
 * Small charts drawn from theme tokens only (no chart library, no fixed colours). The bars and
 * points are real elements that grow with the card (not a stretched picture), and each can be a
 * link: a bar for a day opens the report of that day.
 */

/** The area chart is drawn in a 100 by 100 box and stretched to its panel. */
const BOX = 100;

/**
 * The top of the value scale: four equal steps of a round size (1, 2, 2.5, 5, 10 ...), so the five
 * grid lines carry round numbers. Counts never get half steps.
 */
export function niceTop(max: number): number {
  if (max <= 4) return 4;
  const raw = max / 4;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10]
    .map((factor) => factor * magnitude)
    .find((value) => value >= raw && Number.isInteger(value))!;
  return step * 4;
}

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

/**
 * A filled line over the days: five grid lines with their values, a point for every day (each one can
 * be a link and says its day and value on hover), and the first and last day named under it.
 */
export function LineChart({
  values,
  labels,
  label,
  hrefs,
  titles,
  tipValues,
  formatTick = String,
  startLabel,
  endLabel,
}: {
  values: number[];
  labels: string[];
  label: string;
  hrefs?: Array<string | undefined>;
  titles?: string[];
  /** The value in the hover tip (the full words, for example the exact rupees). */
  tipValues?: string[];
  /** How a grid line value is written (rupees, a count). */
  formatTick?: (value: number) => string;
  /** Under the first and the last point ("14 days ago", "Today"); left out, the labels themselves. */
  startLabel?: string;
  endLabel?: string;
}) {
  const fillId = useId();
  // a value below zero is drawn on the baseline; its words keep the real number
  const drawn = values.map((v) => Math.max(0, v));
  const top = niceTop(Math.max(0, ...drawn));
  const step = BOX / Math.max(1, values.length - 1);
  const x = (i: number) => (values.length === 1 ? BOX / 2 : i * step);
  const y = (v: number) => BOX - (v / top) * BOX;
  const points = drawn.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  const ticks = [4, 3, 2, 1, 0].map((n) => (top / 4) * n);
  return (
    <div className="area-chart" role="group" aria-label={label}>
      <div className="area-chart-y" aria-hidden="true">
        {ticks.map((t) => (
          <span key={t}>{formatTick(t)}</span>
        ))}
      </div>
      <div className="area-chart-plot">
        <svg viewBox={`0 0 ${BOX} ${BOX}`} preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" className="area-chart-stop-top" />
              <stop offset="1" className="area-chart-stop-bottom" />
            </linearGradient>
          </defs>
          {ticks.map((t) => (
            <line
              key={t}
              className="area-chart-grid"
              x1="0"
              x2={BOX}
              y1={y(t)}
              y2={y(t)}
              vectorEffect="non-scaling-stroke"
            />
          ))}
          <polygon
            fill={`url(#${fillId})`}
            points={`${x(0)},${BOX} ${points} ${x(values.length - 1)},${BOX}`}
          />
          <polyline points={points} className="chart-line" vectorEffect="non-scaling-stroke" />
        </svg>
        {drawn.map((v, i) => (
          <span
            key={labels[i] ?? i}
            className="area-chart-hit"
            style={{ left: `${x(i)}%`, width: `${step}%` }}
          >
            <Wrap
              href={hrefs?.[i]}
              title={`${titles?.[i] ?? labels[i]}: ${tipValues?.[i] ?? values[i]}`}
            >
              <span className="area-chart-point" style={{ bottom: `${(v / top) * 100}%` }} />
            </Wrap>
          </span>
        ))}
      </div>
      <div className="area-chart-x" aria-hidden="true">
        <span>{startLabel ?? labels[0]}</span>
        <span>{endLabel ?? labels[labels.length - 1]}</span>
      </div>
    </div>
  );
}

const SLICE_CLASSES = ['chart-s1', 'chart-s2', 'chart-s3', 'chart-s4', 'chart-s5'];

export type DonutSlice = {
  name: string;
  value: number;
  href?: string;
  /** The amount in words (for example the rupees): the hover tip and what a screen reader hears. */
  amount?: string;
};

/**
 * A ring with the total written in the middle and, beside it, each part's name and share in percent.
 * The amounts are in the hover tip and for screen readers.
 */
export function DonutChart({
  slices,
  label,
  total,
  totalLabel,
}: {
  slices: DonutSlice[];
  label: string;
  total: string;
  totalLabel: string;
}) {
  const sum = slices.reduce((s, x) => s + Math.max(0, x.value), 0) || 1;
  const share = (value: number) => (Math.max(0, value) / sum) * 100;
  let offset = 25;
  return (
    <div className="donut-row">
      <div className="donut">
        <svg viewBox="0 0 100 100" className="donut-ring" role="group" aria-label={label}>
          <circle cx="50" cy="50" r="43" className="chart-track" fill="none" />
          {slices.map((s, i) => {
            const part = share(s.value);
            const circle = (
              <circle
                cx="50"
                cy="50"
                r="43"
                pathLength={100}
                fill="none"
                className={SLICE_CLASSES[i % SLICE_CLASSES.length]}
                strokeDasharray={`${part} ${100 - part}`}
                strokeDashoffset={offset}
              >
                <title>{s.amount ? `${s.name}: ${s.amount}` : s.name}</title>
              </circle>
            );
            offset -= part;
            return s.href ? (
              // the legend beside it holds the same link for the keyboard
              <a key={s.name} href={s.href} className="chart-slice-link" tabIndex={-1}>
                {circle}
              </a>
            ) : (
              <g key={s.name}>{circle}</g>
            );
          })}
        </svg>
        <p className="donut-centre">
          <strong>{total}</strong>
          <span>{totalLabel}</span>
        </p>
      </div>
      <ul className="donut-legend">
        {slices.map((s, i) => {
          const words = (
            <>
              <span
                className={`donut-swatch ${SLICE_CLASSES[i % SLICE_CLASSES.length]}`}
                aria-hidden="true"
              />
              <span className="donut-name">{s.name}</span>
              <strong>{Math.round(share(s.value))}%</strong>
              {s.amount ? <span className="sr-only">{s.amount}</span> : null}
            </>
          );
          return (
            <li key={s.name} title={s.amount}>
              {s.href ? (
                <Link href={s.href} className="donut-item">
                  {words}
                </Link>
              ) : (
                <span className="donut-item">{words}</span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
