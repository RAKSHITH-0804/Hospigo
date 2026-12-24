import { amountOn, bedOfDay, dueLines, type Stay, type StayRates } from './ipd-day-count';

const ZONE = 'Asia/Kolkata';
/** A moment written on the hospital clock. */
const at = (local: string) => new Date(`${local}:00+05:30`);

const RATES: StayRates = {
  room: new Map([
    ['general', [{ effectiveFrom: '2026-01-01', paise: 100_000 }]],
    ['semi', [{ effectiveFrom: '2026-01-01', paise: 150_000 }]],
    ['deluxe', [{ effectiveFrom: '2026-01-01', paise: 200_000 }]],
  ]),
  nursing: [{ effectiveFrom: '2026-01-01', paise: 50_000 }],
  dutyDoctor: [{ effectiveFrom: '2026-01-01', paise: 30_000 }],
};

type Move = [category: string, from: string];

/** A stay: admitted, discharged (or still in), and the beds as [category, from]. */
function stay(
  admitted: string,
  discharged: string | null,
  insured: boolean,
  moves: Move[] = [['general', admitted]],
  recorded = admitted,
): Stay {
  return {
    admittedAt: at(admitted),
    recordedAdmittedAt: at(recorded),
    dischargedAt: discharged ? at(discharged) : null,
    insured,
    beds: moves.map(([categoryId, from], i) => {
      const to = moves[i + 1]?.[1] ?? discharged;
      return { id: `bed-${i}`, categoryId, from: at(from), to: to ? at(to) : null };
    }),
  };
}

/** "10 general, 11 -" : each charged day with the room charged for it. */
const rooms = (s: Stay, now = '2027-03-01T09:00', rates = RATES) => {
  const lines = dueLines(s, rates, at(now), ZONE);
  const days = [...new Set(lines.map((l) => l.date))];
  return days.map((date) => {
    const room = lines.find((l) => l.date === date && l.kind === 'ROOM_RENT');
    return `${date.slice(5)} ${room?.categoryId ?? '-'}`;
  });
};

describe('IPD day count: the worked examples', () => {
  const jan10 = '2027-01-10T10:00';

  it.each<[string, Stay, string[]]>([
    [
      'insured: both ends counted',
      stay(jan10, '2027-01-12T15:00', true),
      ['01-10 general', '01-11 general', '01-12 general'],
    ],
    [
      'self-pay: the discharge day is free',
      stay(jan10, '2027-01-12T15:00', false),
      ['01-10 general', '01-11 general'],
    ],
    ['self-pay, same day: one day', stay(jan10, '2027-01-10T18:00', false), ['01-10 general']],
    ['insured, same day: one day', stay(jan10, '2027-01-10T18:00', true), ['01-10 general']],
    [
      'in at 23:59, out at 00:01 (self-pay): the first date only',
      stay('2027-01-10T23:59', '2027-01-11T00:01', false),
      ['01-10 general'],
    ],
    [
      'in at 23:59, out at 00:01 (insured): two days',
      stay('2027-01-10T23:59', '2027-01-11T00:01', true),
      ['01-10 general', '01-11 general'],
    ],
    [
      'in at 00:01 (self-pay): that date, not the one before',
      stay('2027-01-11T00:01', '2027-01-12T09:00', false),
      ['01-11 general'],
    ],
    [
      'month end',
      stay('2027-01-30T10:00', '2027-02-02T10:00', true),
      ['01-30 general', '01-31 general', '02-01 general', '02-02 general'],
    ],
    [
      'year end',
      stay('2026-12-30T10:00', '2027-01-01T10:00', false),
      ['12-30 general', '12-31 general'],
    ],
    [
      'admission time corrected from 12 Jan to 10 Jan: the first room for the added days',
      stay(jan10, '2027-01-13T10:00', false, [['general', '2027-01-12T10:00']], '2027-01-12T10:00'),
      ['01-10 general', '01-11 general', '01-12 general'],
    ],
    [
      'transfer on 11 Jan: the new room from that day',
      stay(jan10, '2027-01-13T10:00', false, [
        ['general', jan10],
        ['deluxe', '2027-01-11T16:00'],
      ]),
      ['01-10 general', '01-11 deluxe', '01-12 deluxe'],
    ],
    [
      'two transfers on 11 Jan: the last room of the day',
      stay(jan10, '2027-01-13T10:00', false, [
        ['general', jan10],
        ['deluxe', '2027-01-11T09:00'],
        ['semi', '2027-01-11T17:00'],
      ]),
      ['01-10 general', '01-11 semi', '01-12 semi'],
    ],
    [
      'a move at exactly 00:00 belongs to the new day',
      stay(jan10, '2027-01-13T10:00', false, [
        ['general', jan10],
        ['deluxe', '2027-01-12T00:00'],
      ]),
      ['01-10 general', '01-11 general', '01-12 deluxe'],
    ],
    [
      'waiting days: no room rent, nursing and duty doctor still count',
      stay(jan10, '2027-01-13T10:00', false, [['general', '2027-01-12T11:00']]),
      ['01-10 -', '01-11 -', '01-12 general'],
    ],
  ])('%s', (_name, s, expected) => {
    expect(rooms(s)).toEqual(expected);
  });

  it('still in hospital: today is not charged yet', () => {
    expect(rooms(stay(jan10, null, false), '2027-01-13T09:00')).toEqual([
      '01-10 general',
      '01-11 general',
      '01-12 general',
    ]);
    expect(rooms(stay(jan10, null, false), '2027-01-10T23:59')).toEqual([]);
  });

  it('changing the insurance flag before discharge only adds or removes the discharge day', () => {
    const s = stay(jan10, '2027-01-12T15:00', false);
    expect(rooms(s)).toHaveLength(2);
    expect(rooms({ ...s, insured: true })).toHaveLength(3);
  });

  it('a rate change applies from its date; earlier days keep the earlier rate', () => {
    const changed: StayRates = {
      ...RATES,
      room: new Map([
        [
          'general',
          [
            { effectiveFrom: '2026-01-01', paise: 100_000 },
            { effectiveFrom: '2027-01-12', paise: 120_000 },
          ],
        ],
      ]),
    };
    const lines = dueLines(stay(jan10, '2027-01-13T10:00', false), changed, at(jan10), ZONE);
    expect(lines.filter((l) => l.kind === 'ROOM_RENT').map((l) => l.paise)).toEqual([
      100_000, 100_000, 120_000,
    ]);
  });

  it('takes the first rate before its date, the newest of one date, and zero when there is none', () => {
    const amounts = [
      { effectiveFrom: '2027-01-05', paise: 1 },
      { effectiveFrom: '2027-01-08', paise: 2 },
      { effectiveFrom: '2027-01-08', paise: 3 },
    ];
    expect(amountOn(amounts, '2027-01-01')).toBe(1);
    expect(amountOn(amounts, '2027-01-07')).toBe(1);
    expect(amountOn(amounts, '2027-01-08')).toBe(3);
    expect(amountOn([], '2027-01-08')).toBe(0);
  });

  it('a zero amount gives no line', () => {
    const free: StayRates = { room: new Map(), nursing: [], dutyDoctor: RATES.dutyDoctor };
    const lines = dueLines(stay(jan10, '2027-01-12T10:00', false), free, at(jan10), ZONE);
    expect(lines.map((l) => l.kind)).toEqual(['DUTY_DOCTOR', 'DUTY_DOCTOR']);
  });

  it('discharged at exactly 00:00: the insured discharge day keeps the bed held', () => {
    const s = stay(jan10, '2027-01-12T00:00', true);
    expect(bedOfDay(s, '2027-01-12', ZONE)?.categoryId).toBe('general');
  });
});
