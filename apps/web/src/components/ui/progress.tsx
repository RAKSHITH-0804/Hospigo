/** A thin progress bar (for example 12 of 18 modules on). `label` names it for screen readers. */
export function Progress({ value, max, label }: { value: number; max: number; label: string }) {
  const safeMax = max > 0 ? max : 1;
  const percent = Math.min(100, Math.max(0, Math.round((value / safeMax) * 100)));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      className="kit-progress"
    >
      <div className="kit-progress-bar" style={{ width: `${percent}%` }} />
    </div>
  );
}
