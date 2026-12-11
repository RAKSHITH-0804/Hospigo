/**
 * How many single units (tablets, capsules, ...) a prescription line asks for, worked out from its three free-text
 * boxes: dose x times per day x days. Only what can be read with certainty is used; anything else gives null and the
 * counter then starts the line at one unit, which the pharmacist changes. Nothing here guesses.
 */

const WORD_NUMBER: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };

const numberOf = (text: string): number | null => {
  const t = text.toLowerCase();
  if (/^\d{1,3}$/.test(t)) return Number(t);
  return WORD_NUMBER[t] ?? null;
};

/** "1 tablet", "2 capsules", "1" -> units per dose. Millilitres, drops, puffs and halves are not counted units. */
export function doseUnits(dose: string): number | null {
  const m = /^\s*(\d{1,2})\s*(tablets?|tabs?|capsules?|caps?|sachets?|pills?)?\s*$/i.exec(dose);
  if (!m || Number(m[1]) < 1) return null;
  return Number(m[1]);
}

/** "1-0-1" -> 2, "Twice a day" -> 2, "BD" -> 2, "Three times a day" -> 3; "SOS", "before food" -> null. */
export function timesPerDay(frequency: string): number | null {
  const f = frequency.trim().toLowerCase();
  const pattern = /^(\d)\s*-\s*(\d)\s*-\s*(\d)(?:\s*-\s*(\d))?$/.exec(f);
  if (pattern) {
    const sum = pattern.slice(1).reduce((n, d) => n + (d === undefined ? 0 : Number(d)), 0);
    return sum >= 1 ? sum : null;
  }
  if (
    /^(od|qd|o\.d\.?|once( a| per| daily| every)?( day| daily)?|daily|at night|hs|h\.s\.?|in the morning|at bedtime)$/.test(
      f,
    )
  )
    return 1;
  if (/^(bd|bid|b\.d\.?|twice( a| per| daily)?( day| daily)?)$/.test(f)) return 2;
  if (/^(tds|tid|t\.d\.s\.?|thrice( a| per| daily)?( day| daily)?)$/.test(f)) return 3;
  if (/^(qid|q\.i\.d\.?)$/.test(f)) return 4;
  const times = /^(\w+) times? (?:a|per|each|every) day$/.exec(f);
  if (times) {
    const n = numberOf(times[1]!);
    return n !== null && n >= 1 && n <= 6 ? n : null;
  }
  return null;
}

/** "5 days" -> 5, "2 weeks" -> 14, "1 month" -> 30; anything else null. */
export function durationDays(duration: string): number | null {
  const m = /^\s*(\d{1,3}|one|two|three|four|five|six)\s*(days?|d|weeks?|wks?|months?)\s*$/i.exec(
    duration,
  );
  if (!m) return null;
  const n = numberOf(m[1]!);
  if (n === null || n < 1) return null;
  const unit = m[2]!.toLowerCase();
  const days = unit.startsWith('d') ? n : unit.startsWith('w') ? n * 7 : n * 30;
  return days <= 365 ? days : null;
}

export function prescribedUnits(line: {
  dose: string;
  frequency: string;
  duration: string;
}): number | null {
  const dose = doseUnits(line.dose);
  const times = timesPerDay(line.frequency);
  const days = durationDays(line.duration);
  if (dose === null || times === null || days === null) return null;
  const total = dose * times * days;
  return total >= 1 && total <= 10_000 ? total : null;
}
