import { staffCopy } from '@/config/staff-copy';
import { dayMonth } from '@/lib/format-datetime';
import { fill } from '@/lib/opd/clinical-format';

/** Admissions of each of the last seven days: one series, so no legend; the card says what it counts. */
export function AdmissionsChart({ days }: { days: { date: string; count: number }[] }) {
  const copy = staffCopy.ipd.dashboard;
  // the tallest day fills most of the box, so a single admission does not read as a full ward
  const top = Math.max(2, ...days.map((d) => d.count)) * 1.15;
  return (
    <>
      {/* a bar is a button: hover, focus or a tap shows its day and count */}
      <ol className="ipd-columns">
        {days.map((d, index) => {
          const said = fill(copy.barLabel, { date: dayMonth(d.date), n: String(d.count) });
          return (
            <li key={d.date}>
              <button type="button" className="ipd-columns-day" aria-label={said} tabIndex={0}>
                <span className="ipd-columns-track">
                  <span
                    className="ipd-columns-fill"
                    style={{ height: `${(d.count / top) * 100}%` }}
                  >
                    <span className="ipd-columns-value">{d.count}</span>
                    <span className="ipd-columns-bar" />
                  </span>
                </span>
                <span className="ipd-columns-label text-muted-foreground">
                  {index === days.length - 1 ? copy.chartToday : dayMonth(d.date)}
                </span>
                <span className="ipd-columns-tip" aria-hidden="true">
                  {said}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      {/* the same numbers for a screen reader */}
      <table className="visually-hidden" aria-label={copy.weekTitle}>
        <thead>
          <tr>
            <th scope="col">{copy.day}</th>
            <th scope="col">{copy.admissions}</th>
          </tr>
        </thead>
        <tbody>
          {days.map((d) => (
            <tr key={d.date}>
              <th scope="row">{dayMonth(d.date)}</th>
              <td>{d.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
