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
      <div className="ipd-columns" aria-hidden="true">
        <ol className="ipd-columns-plot">
          {days.map((d) => (
            <li
              key={d.date}
              title={fill(copy.barLabel, { date: dayMonth(d.date), n: String(d.count) })}
            >
              <span className="ipd-columns-bar" style={{ height: `${(d.count / top) * 100}%` }} />
            </li>
          ))}
        </ol>
        <p className="ipd-columns-ends text-muted-foreground">
          <span>{days[0] ? dayMonth(days[0].date) : ''}</span>
          <span>{copy.chartToday}</span>
        </p>
      </div>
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
