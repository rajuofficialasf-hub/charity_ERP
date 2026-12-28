import { describe, expect, it } from 'vitest';
import { planPlacement, type PlannedAnimal } from './placement.js';

const cow = (number: number, taken: number, fillable = true): PlannedAnimal => ({
  type: 'cow',
  number,
  taken,
  fillable,
});

describe('the placement of donors in animals', () => {
  it('sends 3 shares past a cow with 2 free to the next cow with room', () => {
    const plan = planPlacement([cow(1, 5), cow(2, 1)], [{ donorId: 'a', cowShares: 3, goats: 0 }]);
    expect(plan).toEqual({
      created: [],
      placements: [{ donorId: 'a', type: 'cow', number: 2, shares: 3 }],
    });
  });

  it('makes a whole cow of 7 shares', () => {
    const plan = planPlacement([cow(1, 2)], [{ donorId: 'a', cowShares: 7, goats: 0 }]);
    expect(plan.created).toEqual([{ type: 'cow', number: 2 }]);
    expect(plan.placements).toEqual([{ donorId: 'a', type: 'cow', number: 2, shares: 7 }]);
  });

  it('makes one whole cow and 3 shares in another of 10 shares', () => {
    const plan = planPlacement([], [{ donorId: 'a', cowShares: 10, goats: 0 }]);
    expect(plan.placements).toEqual([
      { donorId: 'a', type: 'cow', number: 1, shares: 7 },
      { donorId: 'a', type: 'cow', number: 2, shares: 3 },
    ]);
  });

  it('never fills a cow whose donors were told', () => {
    const plan = planPlacement([cow(1, 2, false)], [{ donorId: 'a', cowShares: 1, goats: 0 }]);
    expect(plan.placements).toEqual([{ donorId: 'a', type: 'cow', number: 2, shares: 1 }]);
  });

  it('makes each goat its own animal and fills an emptied goat first', () => {
    const goats: PlannedAnimal[] = [
      { type: 'goat', number: 1, taken: 1, fillable: true },
      { type: 'goat', number: 2, taken: 0, fillable: true },
    ];
    const plan = planPlacement(goats, [{ donorId: 'a', cowShares: 0, goats: 2 }]);
    expect(plan.created).toEqual([{ type: 'goat', number: 3 }]);
    expect(plan.placements.map((p) => p.number)).toEqual([2, 3]);
  });

  it('continues the numbers after the highest, never reusing one', () => {
    const plan = planPlacement(
      [cow(4, 7, false), cow(2, 7)],
      [
        { donorId: 'a', cowShares: 2, goats: 0 },
        { donorId: 'b', cowShares: 5, goats: 0 },
        { donorId: 'c', cowShares: 1, goats: 0 },
      ],
    );
    expect(plan.created).toEqual([
      { type: 'cow', number: 5 },
      { type: 'cow', number: 6 },
    ]);
    expect(plan.placements.map((p) => [p.donorId, p.number])).toEqual([
      ['a', 5],
      ['b', 5],
      ['c', 6],
    ]);
  });

  it('fills a cow emptied by a cancel before a cow with room', () => {
    const plan = planPlacement([cow(1, 5), cow(2, 0)], [{ donorId: 'a', cowShares: 2, goats: 0 }]);
    expect(plan.placements).toEqual([{ donorId: 'a', type: 'cow', number: 2, shares: 2 }]);
  });

  it('fills a cow emptied by a cancel before making a new one', () => {
    const plan = planPlacement([cow(1, 7), cow(2, 0)], [{ donorId: 'a', cowShares: 7, goats: 0 }]);
    expect(plan.created).toEqual([]);
    expect(plan.placements).toEqual([{ donorId: 'a', type: 'cow', number: 2, shares: 7 }]);
  });
});
