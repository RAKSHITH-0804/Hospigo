import { staffCopy } from '@/config/staff-copy';
import { dayMonth } from '@/lib/format-datetime';
import { fill } from '@/lib/opd/clinical-format';

/** Where the lines behind the bars sit: the top of the scale, its half, and zero. */
function scaleOf(days: { count: number }[]): number {
  const most = Math.max(0, ...days.map((d) => d.count));
  // an even number, so the middle line is a whole number too
  return most <= 2 ? 2 : most + (most % 2);
}

/** Admissions of each of the last seven days: one series, so no legend; the card says what it counts. */
export function AdmissionsChart({ days }: { days: { date: string; count: number }[] }) {
  const copy = staffCopy.ipd.dashboard;
  const top = scaleOf(days);
  return (
    <>
      <div className="ipd-chart" aria-hidden="true">
        <div className="ipd-chart-axis type-small text-muted-foreground">
          <span>{top}</span>
          <span>{top / 2}</span>
          <span>0</span>
        </div>
        <ol className="ipd-chart-plot">
          {days.map((d) => (
            <li
              key={d.date}
              title={fill(copy.barLabel, { date: dayMonth(d.date), n: String(d.count) })}
            >
              <span className="ipd-chart-track">
                <span className="ipd-chart-bar" style={{ height: `${(d.count / top) * 100}%` }} />
              </span>
              {/* day over month, so seven dates fit a narrow card */}
              <span className="ipd-chart-date type-small text-muted-foreground">
                {dayMonth(d.date)
                  .split(' ')
                  .map((part) => (
                    <span key={part}>{part}</span>
                  ))}
              </span>
            </li>
          ))}
        </ol>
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
