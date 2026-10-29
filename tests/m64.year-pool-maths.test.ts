import { describe, it, expect } from 'vitest';
import { MAX_NET_PROFIT_PAISE, yearPoolMaths, type BandId } from '../lib/admin-pool/config';

/** M6.4 E4 — the yearly pool's maths (plan §2.4.4 step 3, SI-32), in BigInt. Pure. */

const bands = (alloc: number[], members: number[]) =>
  alloc.map((allocationBp, i) => ({ bandId: `band${i + 1}` as BandId, allocationBp, members: members[i] }));

describe('the worked example (plan §6.3), pinned', () => {
  const r = yearPoolMaths(123_456_700, 1000, bands([1000, 1500, 2000, 2500, 3000], [3, 0, 2, 1, 4]));

  it('the pool and the band shares; the allocation rounding is 1 paisa, kept', () => {
    expect(r.poolPaise).toBe(12_345_670);
    expect(r.bands.map((b) => b.bandSharePaise)).toEqual([1_234_567, 1_851_850, 2_469_134, 3_086_417, 3_703_701]);
    expect(r.bands.reduce((s, b) => s + b.bandSharePaise, 0)).toBe(12_345_669);
    expect(r.allocationRoundingPaise).toBe(1);
  });

  it('each band: share each, paid, kept; band 2 is not paid', () => {
    expect(r.bands.map((b) => [b.bandId, b.members, b.sharePaise, b.paidPaise, b.keptPaise, b.paid])).toEqual([
      ['band1', 3, 411_522, 1_234_566, 1, true],
      ['band2', 0, 0, 0, 1_851_850, false],
      ['band3', 2, 1_234_567, 2_469_134, 0, true],
      ['band4', 1, 3_086_417, 3_086_417, 0, true],
      ['band5', 4, 925_925, 3_703_700, 1, true],
    ]);
  });

  it('paid 10493817; the company keeps 1851853 = 1 + 1 + 1851850 + 0 + 0 + 1; paid + kept = the pool', () => {
    expect(r.payTotalPaise).toBe(10_493_817);
    expect(r.companyKeepsPaise).toBe(1_851_853);
    expect(r.allocationRoundingPaise + r.bands.reduce((s, b) => s + b.keptPaise, 0)).toBe(r.companyKeepsPaise);
    expect(r.payTotalPaise + r.companyKeepsPaise).toBe(r.poolPaise);
  });
});

describe('the rules', () => {
  it('an empty band keeps its whole share', () => {
    const r = yearPoolMaths(1_000_000, 1000, bands([2000, 2000, 2000, 2000, 2000], [1, 0, 0, 0, 0]));
    expect(r.poolPaise).toBe(100_000);
    expect(r.payTotalPaise).toBe(20_000);
    expect(r.companyKeepsPaise).toBe(80_000);
    expect(r.bands.filter((b) => !b.paid).map((b) => b.keptPaise)).toEqual([20_000, 20_000, 20_000, 20_000]);
  });

  it('a band whose share each would round to 0 shows share 0 with members (the preview refuses it: POOL_TOO_SMALL)', () => {
    // ₹1 at 10% = 10 paise; band 1's 20% = 2 paise over 3 members.
    const r = yearPoolMaths(100, 1000, bands([2000, 2000, 2000, 2000, 2000], [3, 0, 0, 0, 0]));
    expect(r.bands[0]).toMatchObject({ bandSharePaise: 2, members: 3, sharePaise: 0, paidPaise: 0, keptPaise: 2, paid: true });
  });

  it('for any inputs, paid + kept = the pool, and every figure is a whole number', () => {
    const cases: Array<[number, number, number[], number[]]> = [
      [99_999_999, 1, [1, 2, 3, 4, 9990], [7, 11, 13, 17, 19]],
      [1, 10000, [0, 0, 0, 0, 10000], [0, 0, 0, 0, 1]],
      [333_333_333, 3333, [3333, 3333, 3334, 0, 0], [3, 7, 9, 0, 0]],
    ];
    for (const [net, bp, alloc, members] of cases) {
      const r = yearPoolMaths(net, bp, bands(alloc, members));
      expect(r.payTotalPaise + r.companyKeepsPaise).toBe(r.poolPaise);
      for (const v of [r.poolPaise, r.payTotalPaise, r.companyKeepsPaise, ...r.bands.flatMap((b) => [b.bandSharePaise, b.sharePaise, b.paidPaise, b.keptPaise])]) {
        expect(Number.isSafeInteger(v) && v >= 0).toBe(true);
      }
    }
  });

  it('exact in BigInt at ₹1,000 crore and 100%', () => {
    const r = yearPoolMaths(MAX_NET_PROFIT_PAISE, 10000, bands([1000, 1500, 2000, 2500, 3000], [7, 200, 3, 1, 9]));
    expect(r.poolPaise).toBe(MAX_NET_PROFIT_PAISE);
    expect(r.bands.map((b) => b.bandSharePaise)).toEqual([100_000_000_000, 150_000_000_000, 200_000_000_000, 250_000_000_000, 300_000_000_000]);
    expect(r.bands[0]).toMatchObject({ sharePaise: 14_285_714_285, paidPaise: 99_999_999_995, keptPaise: 5 });
    expect(r.payTotalPaise + r.companyKeepsPaise).toBe(MAX_NET_PROFIT_PAISE);
  });

  it('refuses fractions and negatives', () => {
    expect(() => yearPoolMaths(10.5, 1000, bands([10000, 0, 0, 0, 0], [1, 0, 0, 0, 0]))).toThrow();
    expect(() => yearPoolMaths(100, -1, bands([10000, 0, 0, 0, 0], [1, 0, 0, 0, 0]))).toThrow();
    expect(() => yearPoolMaths(100, 1000, bands([10000, 0, 0, 0, 0], [1.5, 0, 0, 0, 0]))).toThrow();
  });
});
