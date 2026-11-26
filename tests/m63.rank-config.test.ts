import { describe, it, expect } from 'vitest';
import {
  MAX_STEPS,
  STEP_ERRORS,
  describeStepChanges,
  isStepReached,
  newlyReachableSteps,
  nextStep,
  rankFor,
  sortSteps,
  storedSteps,
  validateSteps,
  type RankStep,
} from '../lib/ranks/config';

/** M6.3 D3 — rank steps: validation, ids, ordering and the rank maths (plan A5). Pure. */

let counter = 0;
const newId = () => `new_${++counter}`;

const money = (id: string, name: string, minMembers: number, amountPaise: number): RankStep => ({
  id,
  name,
  minMembers,
  reward: { type: 'wallet', amountPaise },
});
const gift = (id: string, name: string, minMembers: number, description: string): RankStep => ({
  id,
  name,
  minMembers,
  reward: { type: 'gift', description },
});

const BRONZE = money('b', 'Bronze', 25, 100000);
const SILVER = gift('s', 'Silver', 50, 'Cap and bag');
const GOLD = money('g', 'Gold', 100, 500000);

describe('validateSteps', () => {
  it('accepts valid steps, trims text and sorts by members', () => {
    const r = validateSteps(
      [
        { id: 'g', name: ' Gold ', minMembers: 100, reward: { type: 'wallet', amountPaise: 500000 } },
        { id: 'b', name: 'Bronze', minMembers: 25, reward: { type: 'wallet', amountPaise: 100000 } },
        { id: 's', name: 'Silver', minMembers: 50, reward: { type: 'gift', description: '  Cap and bag ' } },
      ],
      { existingIds: ['b', 's', 'g'], newId }
    );
    expect(r).toEqual({ ok: true, steps: [BRONZE, SILVER, GOLD] });
  });

  it('an empty list is valid (ranks switched off)', () => {
    expect(validateSteps([], { newId })).toEqual({ ok: true, steps: [] });
  });

  it('a new step gets a server id; an edited step keeps its id', () => {
    const r = validateSteps(
      [
        { id: 'b', name: 'Bronze+', minMembers: 20, reward: { type: 'wallet', amountPaise: 100000 } },
        { name: 'Platinum', minMembers: 250, reward: { type: 'gift', description: 'Trip' } },
      ],
      { existingIds: ['b'], newId: () => 'generated' }
    );
    expect(r.ok && r.steps.map((s) => s.id)).toEqual(['b', 'generated']);
  });

  it('refuses an unknown id, and an id used twice', () => {
    const r1 = validateSteps([{ id: 'ghost', name: 'X', minMembers: 1, reward: { type: 'gift', description: 'x' } }], {
      existingIds: ['b'],
      newId,
    });
    expect(r1).toMatchObject({ ok: false, fieldErrors: { '0.id': STEP_ERRORS.id } });
    const r2 = validateSteps(
      [
        { id: 'b', name: 'A', minMembers: 1, reward: { type: 'gift', description: 'x' } },
        { id: 'b', name: 'B', minMembers: 2, reward: { type: 'gift', description: 'y' } },
      ],
      { existingIds: ['b'], newId }
    );
    expect(r2).toMatchObject({ ok: false, fieldErrors: { '1.id': STEP_ERRORS.id } });
  });

  it.each([
    ['an empty name', { name: '   ' }, '0.name', STEP_ERRORS.name],
    ['a 41-character name', { name: 'x'.repeat(41) }, '0.name', STEP_ERRORS.nameLong],
    ['0 members', { minMembers: 0 }, '0.minMembers', STEP_ERRORS.members],
    ['fractional members', { minMembers: 2.5 }, '0.minMembers', STEP_ERRORS.members],
    ['members as text', { minMembers: '10' }, '0.minMembers', STEP_ERRORS.members],
    ['a zero amount', { reward: { type: 'wallet', amountPaise: 0 } }, '0.reward.amountPaise', STEP_ERRORS.amount],
    ['paise in the amount', { reward: { type: 'wallet', amountPaise: 100050 } }, '0.reward.amountPaise', STEP_ERRORS.amountWhole],
    ['an empty gift', { reward: { type: 'gift', description: ' ' } }, '0.reward.description', STEP_ERRORS.gift],
    ['a 201-character gift', { reward: { type: 'gift', description: 'g'.repeat(201) } }, '0.reward.description', STEP_ERRORS.giftLong],
    ['an unknown reward type', { reward: { type: 'cash' } }, '0.reward.type', STEP_ERRORS.rewardType],
  ])('refuses %s with the UX message', (_name, over, key, message) => {
    const r = validateSteps([{ name: 'Step', minMembers: 10, reward: { type: 'wallet', amountPaise: 100 }, ...over }], { newId });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fieldErrors[key]).toBe(message);
  });

  it('a 40-character name and a 200-character gift are fine', () => {
    const r = validateSteps([{ name: 'x'.repeat(40), minMembers: 1, reward: { type: 'gift', description: 'g'.repeat(200) } }], { newId });
    expect(r.ok).toBe(true);
  });

  it('thresholds must be unique', () => {
    const r = validateSteps(
      [
        { name: 'A', minMembers: 50, reward: { type: 'gift', description: 'x' } },
        { name: 'B', minMembers: 50, reward: { type: 'gift', description: 'y' } },
      ],
      { newId }
    );
    expect(r).toMatchObject({ ok: false, fieldErrors: { '1.minMembers': 'Another step already uses 50 members.' } });
  });

  it(`at most ${MAX_STEPS} steps`, () => {
    const step = (i: number) => ({ name: `S${i}`, minMembers: i + 1, reward: { type: 'gift', description: 'x' } });
    expect(validateSteps(Array.from({ length: MAX_STEPS }, (_, i) => step(i)), { newId }).ok).toBe(true);
    expect(validateSteps(Array.from({ length: MAX_STEPS + 1 }, (_, i) => step(i)), { newId })).toMatchObject({
      ok: false,
      error: STEP_ERRORS.tooMany,
    });
  });

  it('refuses something that is not a list', () => {
    expect(validateSteps({ steps: [] }, { newId }).ok).toBe(false);
  });
});

describe('rankFor and nextStep', () => {
  const steps = [GOLD, BRONZE, SILVER];

  it('the rank is the highest step reached', () => {
    expect(rankFor(0, steps)).toBeNull();
    expect(rankFor(24, steps)).toBeNull();
    expect(rankFor(25, steps)).toEqual(BRONZE);
    expect(rankFor(99, steps)).toEqual(SILVER);
    expect(rankFor(100, steps)).toEqual(GOLD);
    expect(rankFor(5000, steps)).toEqual(GOLD);
    expect(rankFor(10, [])).toBeNull();
  });

  it('the next step is the first not yet reached', () => {
    expect(nextStep(0, steps)).toEqual(BRONZE);
    expect(nextStep(25, steps)).toEqual(SILVER);
    expect(nextStep(100, steps)).toBeNull();
    expect(nextStep(0, [])).toBeNull();
  });

  it('sortSteps sorts by members without changing the input', () => {
    const input = [GOLD, BRONZE];
    expect(sortSteps(input)).toEqual([BRONZE, GOLD]);
    expect(input).toEqual([GOLD, BRONZE]);
  });
});

describe('describeStepChanges', () => {
  it('added, removed and changed steps, field by field', () => {
    const before = [BRONZE, SILVER, GOLD];
    const after = [
      { ...BRONZE, minMembers: 20 },
      { ...SILVER, name: 'Silver star', reward: { type: 'wallet' as const, amountPaise: 200000 } },
      money('p', 'Platinum', 250, 1000000),
    ];
    const c = describeStepChanges(before, after);
    expect(c.added).toEqual([money('p', 'Platinum', 250, 1000000)]);
    expect(c.removed).toEqual([GOLD]);
    expect(c.changed).toEqual([
      { id: 'b', before: BRONZE, after: after[0], fields: [{ field: 'minMembers', before: 25, after: 20 }] },
      {
        id: 's',
        before: SILVER,
        after: after[1],
        fields: [
          { field: 'name', before: 'Silver', after: 'Silver star' },
          { field: 'reward', before: SILVER.reward, after: { type: 'wallet', amountPaise: 200000 } },
        ],
      },
    ]);
    // Steps more members can now reach: the new one and the lowered one.
    expect(newlyReachableSteps(c).map((s) => s.id).sort()).toEqual(['b', 'p']);
  });

  it('no change is no change', () => {
    expect(describeStepChanges([BRONZE, GOLD], [GOLD, BRONZE])).toEqual({ added: [], removed: [], changed: [] });
  });

  it('a raised threshold is a change, but not newly reachable', () => {
    const c = describeStepChanges([BRONZE], [{ ...BRONZE, minMembers: 30 }]);
    expect(c.changed).toHaveLength(1);
    expect(newlyReachableSteps(c)).toEqual([]);
  });
});

describe('storedSteps', () => {
  it('reads stored steps defensively and sorts them', () => {
    expect(
      storedSteps({
        steps: [GOLD, { id: 'x', name: 'Broken', minMembers: 0, reward: { type: 'gift', description: 'x' } }, BRONZE, 'junk'],
      })
    ).toEqual([BRONZE, GOLD]);
    expect(storedSteps(null)).toEqual([]);
    expect(storedSteps({})).toEqual([]);
  });

  it('reads minSalesPaise and minChains when present', () => {
    const stepWithSales: RankStep = {
      id: 'step1',
      name: 'Leader',
      minMembers: 5,
      minChains: 5,
      minSalesPaise: 10000000,
      reward: { type: 'gift', description: 'Bike' },
    };
    expect(storedSteps({ steps: [stepWithSales] })).toEqual([stepWithSales]);
  });
});

describe('Multi-criteria AND condition (5 members + 5 chains + 1 Lakh sale)', () => {
  const ONE_LAKH_PAISE = 10000000; // ₹1,00,000 = 100,00,000 paise
  const AND_STEP: RankStep = {
    id: 'and_step',
    name: 'Top Performer',
    minMembers: 5,
    minChains: 5,
    minSalesPaise: ONE_LAKH_PAISE,
    reward: { type: 'gift', description: 'Special Gift & Cash' },
  };

  it('isStepReached requires all AND conditions to be satisfied', () => {
    // 1. None met
    expect(isStepReached(AND_STEP, { activeMembers: 0, chainSalesPaise: 0, completedChainsCount: 0 })).toBe(false);

    // 2. Only 5 members met (missing chains and sales)
    expect(isStepReached(AND_STEP, { activeMembers: 5, chainSalesPaise: 0, completedChainsCount: 0 })).toBe(false);

    // 3. 5 members and 5 chains met, but sales < 1 Lakh
    expect(isStepReached(AND_STEP, { activeMembers: 5, chainSalesPaise: 5000000, completedChainsCount: 5 })).toBe(false);

    // 4. 5 members and 1 Lakh sales met, but chains < 5
    expect(isStepReached(AND_STEP, { activeMembers: 5, chainSalesPaise: ONE_LAKH_PAISE, completedChainsCount: 4 })).toBe(false);

    // 5. 1 Lakh sales and 5 chains met, but active members < 5
    expect(isStepReached(AND_STEP, { activeMembers: 4, chainSalesPaise: ONE_LAKH_PAISE, completedChainsCount: 5 })).toBe(false);

    // 6. ALL 3 MET: 5 members AND 5 chains AND 1 Lakh sales!
    expect(isStepReached(AND_STEP, { activeMembers: 5, chainSalesPaise: ONE_LAKH_PAISE, completedChainsCount: 5 })).toBe(true);

    // 7. Surpassing all 3 criteria
    expect(isStepReached(AND_STEP, { activeMembers: 10, chainSalesPaise: 20000000, completedChainsCount: 8 })).toBe(true);
  });

  it('rankFor and nextStep evaluate MemberRankStats against AND criteria', () => {
    const steps = [AND_STEP];

    // Under sales threshold -> no rank, next is AND_STEP
    expect(rankFor({ activeMembers: 5, chainSalesPaise: 9000000, completedChainsCount: 5 }, steps)).toBeNull();
    expect(nextStep({ activeMembers: 5, chainSalesPaise: 9000000, completedChainsCount: 5 }, steps)).toEqual(AND_STEP);

    // Meets all AND criteria -> achieved AND_STEP
    expect(rankFor({ activeMembers: 5, chainSalesPaise: ONE_LAKH_PAISE, completedChainsCount: 5 }, steps)).toEqual(AND_STEP);
    expect(nextStep({ activeMembers: 5, chainSalesPaise: ONE_LAKH_PAISE, completedChainsCount: 5 }, steps)).toBeNull();
  });

  it('validates minSalesPaise and minChains in validateSteps', () => {
    // Valid configuration
    const valid = validateSteps(
      [
        {
          name: 'Step 1',
          minMembers: 5,
          minChains: 5,
          minSalesPaise: 10000000,
          reward: { type: 'wallet', amountPaise: 100000 },
        },
      ],
      { newId: () => 's1' }
    );
    expect(valid.ok).toBe(true);

    // Invalid: fractional chains
    const badChains = validateSteps(
      [
        {
          name: 'Step 1',
          minMembers: 5,
          minChains: 2.5,
          reward: { type: 'wallet', amountPaise: 100000 },
        },
      ],
      { newId: () => 's1' }
    );
    expect(badChains.ok).toBe(false);

    // Invalid: negative sales
    const badSales = validateSteps(
      [
        {
          name: 'Step 1',
          minMembers: 5,
          minSalesPaise: -500,
          reward: { type: 'wallet', amountPaise: 100000 },
        },
      ],
      { newId: () => 's1' }
    );
    expect(badSales.ok).toBe(false);
  });
});
