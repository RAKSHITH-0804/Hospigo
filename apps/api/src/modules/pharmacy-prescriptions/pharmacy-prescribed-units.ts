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
  // a bare number is "times a day" (the doctor's form takes numbers: 1, 2, 3)
  if (/^\d$/.test(f)) return Number(f) >= 1 && Number(f) <= 6 ? Number(f) : null;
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

/** "5 days" -> 5, "2 weeks" -> 14, "1 month" -> 30, a bare "15" -> 15 days; anything else null. */
export function durationDays(duration: string): number | null {
  const bare = /^\s*(\d{1,3})\s*$/.exec(duration);
  if (bare) return Number(bare[1]) >= 1 && Number(bare[1]) <= 365 ? Number(bare[1]) : null;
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

/** What the medicine itself says about ONE sold unit (a bottle, an inhaler): its strength text and unit name. */
export type PrescribedMedicine = {
  strength: string | null;
  unit: string | null;
  unitsPerPack: number;
};

/** "5 ml" -> 5. */
export function doseMillilitres(dose: string): number | null {
  const m = /^\s*(\d{1,3}(?:\.\d)?)\s*ml\s*$/i.exec(dose);
  return m && Number(m[1]) > 0 ? Number(m[1]) : null;
}

/** "2 puffs" -> 2. */
export function dosePuffs(dose: string): number | null {
  const m = /^\s*(\d{1,2})\s*puffs?\s*$/i.exec(dose);
  return m && Number(m[1]) > 0 ? Number(m[1]) : null;
}

/**
 * Whole units (bottles, inhalers) for a dose in ml or puffs: the total asked for divided by what ONE unit holds, rounded
 * up. What one unit holds is read from the strength text ("100 ml", "200 puffs"); when it is not written there, null.
 */
function measuredUnits(
  total: number,
  dose: string,
  medicine: PrescribedMedicine | undefined,
): number | null {
  if (!medicine || medicine.unitsPerPack !== 1 || !medicine.strength) return null;
  const ml = doseMillilitres(dose) !== null;
  const puffs = dosePuffs(dose) !== null;
  const per = ml
    ? /(\d{1,4}(?:\.\d)?)\s*ml\b/i.exec(medicine.strength)
    : puffs
      ? /(\d{1,4})\s*puffs\b/i.exec(medicine.strength)
      : null;
  if (!per || Number(per[1]) <= 0) return null;
  const units = Math.ceil(total / Number(per[1]));
  return units >= 1 && units <= 1000 ? units : null;
}

export function prescribedUnits(
  line: { dose: string; frequency: string; duration: string },
  medicine?: PrescribedMedicine,
): number | null {
  const times = timesPerDay(line.frequency);
  const days = durationDays(line.duration);
  if (times === null || days === null) return null;
  const measured = doseMillilitres(line.dose) ?? dosePuffs(line.dose);
  if (measured !== null) return measuredUnits(measured * times * days, line.dose, medicine);
  const dose = doseUnits(line.dose);
  if (dose === null) return null;
  const total = dose * times * days;
  return total >= 1 && total <= 10_000 ? total : null;
}

/**
 * The whole amount of the dose over the course, in the words of the dose: "1 tablet", "Once a day", "15 days" ->
 * "15 tablets"; "5 ml", "TDS", "5 days" -> "75 ml"; "2 puffs", "Twice a day", "7 days" -> "28 puffs". Null when the
 * dose, the frequency or the duration cannot be read with certainty.
 */
export function totalDoseText(
  line: {
    dose: string;
    frequency: string;
    duration: string;
  },
  medicine?: { unit: string | null },
): string | null {
  const times = timesPerDay(line.frequency);
  const days = durationDays(line.duration);
  const m = /^\s*(\d{1,3}(?:\.\d)?)\s*([a-z]+)?\s*$/i.exec(line.dose);
  if (!m || times === null || days === null || Number(m[1]) <= 0) return null;
  const total = Math.round(Number(m[1]) * times * days * 10) / 10;
  if (total < 1 || total > 10_000) return null;
  const word = (m[2] ?? '').toLowerCase();
  if (word === '') {
    // a bare number counts units of the medicine itself ("15" of a tablet medicine = "15 tablets")
    const unit = medicine?.unit?.toLowerCase();
    return unit ? `${total} ${total === 1 ? unit : `${unit}s`}` : String(total);
  }
  if (word === 'ml') return `${total} ml`;
  const singular = word.replace(/s$/, '');
  return `${total} ${total === 1 ? singular : `${singular}s`}`;
}
