import {
  citiesOfState,
  INDIA_STATE_NAMES,
  INDIA_STATES_CITIES,
  KARNATAKA_DISTRICTS,
} from '@/data/india-states-cities';

describe('India states and cities', () => {
  it('lists all 28 states and 8 union territories once each', () => {
    expect(INDIA_STATES_CITIES.filter((s) => s.kind === 'STATE')).toHaveLength(28);
    expect(INDIA_STATES_CITIES.filter((s) => s.kind === 'UT')).toHaveLength(8);
    expect(new Set(INDIA_STATE_NAMES).size).toBe(36);
  });

  it('every state has at least one city, with no blanks and no repeats', () => {
    for (const state of INDIA_STATES_CITIES) {
      const cities = citiesOfState(state.name);
      expect({ state: state.name, n: cities.length > 0 }).toEqual({ state: state.name, n: true });
      expect(new Set(cities).size).toBe(cities.length);
      expect(cities.every((c) => c.trim() === c && c !== '')).toBe(true);
    }
  });

  it('Karnataka is complete by district (31 districts) and its city list is made from them', () => {
    expect(Object.keys(KARNATAKA_DISTRICTS)).toHaveLength(31);
    const cities = citiesOfState('Karnataka');
    for (const list of Object.values(KARNATAKA_DISTRICTS)) {
      expect(list.length).toBeGreaterThan(0);
      for (const city of list) expect(cities).toContain(city);
    }
    expect(cities).toEqual(
      expect.arrayContaining(['Hubballi', 'Dharwad', 'Mangaluru', 'Bengaluru']),
    );
  });

  it('an unknown state gives an empty list', () => {
    expect(citiesOfState('')).toEqual([]);
    expect(citiesOfState('Atlantis')).toEqual([]);
  });
});
