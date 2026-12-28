import { COW_SHARES } from './shares.js';

export type AnimalType = 'cow' | 'goat';

/** An animal of the session as the planner reads it. */
export interface PlannedAnimal {
  type: AnimalType;
  number: number;
  /** Shares already taken: 0 to 7 on a cow, 0 or 1 on a goat. */
  taken: number;
  /** False once its donors were told: a notified animal is never filled. */
  fillable: boolean;
}

/** A donor not yet placed, in the order they are placed. */
export interface DonorToPlace {
  donorId: string;
  cowShares: number;
  goats: number;
}

export interface Placement {
  donorId: string;
  type: AnimalType;
  number: number;
  shares: number;
}

export interface PlacementPlan {
  /** Animals to create, numbered after the highest number of their type. */
  created: { type: AnimalType; number: number }[];
  placements: Placement[];
}

/**
 * Where each donor's shares go. A donor's cow shares stay in one cow: each seven make a whole cow and
 * the rest goes to one cow: an animal emptied by a cancel first, then the lowest-numbered cow not yet
 * notified with enough room, else a new one. A goat is one animal each, an emptied goat first. A share
 * already placed never moves, and a number is never used twice, so an animal left empty by a cancel
 * keeps its number and is filled again.
 */
export function planPlacement(animals: readonly PlannedAnimal[], donors: readonly DonorToPlace[]) {
  // an animal that arrives empty was emptied by a cancel: it is filled before any other
  const pool = animals.map((a) => ({ ...a, emptied: a.taken === 0 }));
  const created: PlacementPlan['created'] = [];
  const placements: Placement[] = [];
  const highest = (type: AnimalType) =>
    pool.reduce((top, a) => (a.type === type ? Math.max(top, a.number) : top), 0);

  const room = (type: AnimalType, needed: number) => {
    const size = type === 'cow' ? COW_SHARES : 1;
    const found = pool
      .filter((a) => a.type === type && a.fillable && size - a.taken >= needed)
      .sort((x, y) => Number(y.emptied) - Number(x.emptied) || x.number - y.number)[0];
    if (found) return found;
    const fresh = { type, number: highest(type) + 1, taken: 0, fillable: true, emptied: false };
    pool.push(fresh);
    created.push({ type, number: fresh.number });
    return fresh;
  };

  const place = (donorId: string, type: AnimalType, shares: number) => {
    const animal = room(type, shares);
    animal.taken += shares;
    placements.push({ donorId, type, number: animal.number, shares });
  };

  for (const donor of donors) {
    const whole = Math.floor(donor.cowShares / COW_SHARES);
    const rest = donor.cowShares % COW_SHARES;
    for (let i = 0; i < whole; i += 1) place(donor.donorId, 'cow', COW_SHARES);
    if (rest > 0) place(donor.donorId, 'cow', rest);
    for (let i = 0; i < donor.goats; i += 1) place(donor.donorId, 'goat', 1);
  }
  return { created, placements } satisfies PlacementPlan;
}
