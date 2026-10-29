import { describe, it, expect } from 'vitest';
import { ChainSalesError, sumSubtrees } from '../lib/admin-pool/chain-sales';

/** M6.4 E4 — chain sales: own plus every depth below, by the sponsor tree now (decision 3, SI-31). Pure. */

const tree = (pairs: Array<[string, string | null]>) => new Map(pairs);
const values = (pairs: Array<[string, number]>) => new Map(pairs);

describe('sumSubtrees', () => {
  it('a 6-level chain: each member is their own sales plus everyone below', () => {
    const sponsors = tree([
      ['c0', null],
      ['c1', 'c0'],
      ['c2', 'c1'],
      ['c3', 'c2'],
      ['c4', 'c3'],
      ['c5', 'c4'],
      ['c6', 'c5'],
    ]);
    const own = values([
      ['c0', 1],
      ['c1', 10],
      ['c2', 100],
      ['c3', 1_000],
      ['c4', 10_000],
      ['c5', 100_000],
      ['c6', 1_000_000],
    ]);
    expect(Object.fromEntries(sumSubtrees(sponsors, own))).toEqual({
      c0: 1_111_111,
      c1: 1_111_110,
      c2: 1_111_100,
      c3: 1_111_000,
      c4: 1_110_000,
      c5: 1_100_000,
      c6: 1_000_000,
    });
  });

  it('overlapping chains: a sale counts for the seller and for every sponsor above, in each chain', () => {
    // r sponsors a and b; a sponsors x; b sponsors y. x's sale counts for x, a and r; y's for y, b and r.
    const sponsors = tree([
      ['r', null],
      ['a', 'r'],
      ['b', 'r'],
      ['x', 'a'],
      ['y', 'b'],
    ]);
    const own = values([
      ['x', 500],
      ['y', 700],
      ['a', 3],
    ]);
    expect(Object.fromEntries(sumSubtrees(sponsors, own))).toEqual({ r: 1203, a: 503, b: 700, x: 500, y: 700 });
  });

  it('members without sales are 0; a sponsor that does not exist makes a root', () => {
    const out = sumSubtrees(tree([['e', 'missing'], ['f', 'e']]), values([['f', 40]]));
    expect(Object.fromEntries(out)).toEqual({ e: 40, f: 40 });
    expect(out.has('missing')).toBe(false);
  });

  it('a seller that is not a user still has their own total, as a root', () => {
    expect(Object.fromEntries(sumSubtrees(tree([['a', null]]), values([['ghost', 9]])))).toEqual({ a: 0, ghost: 9 });
  });

  it('a cycle is refused with SPONSOR_CYCLE and never loops, including a self-sponsor', () => {
    const cycle = tree([['r', null], ['x', 'y'], ['y', 'z'], ['z', 'x']]);
    expect(() => sumSubtrees(cycle, values([]))).toThrow(ChainSalesError);
    try {
      sumSubtrees(cycle, values([]));
    } catch (e) {
      expect((e as ChainSalesError).code).toBe('SPONSOR_CYCLE');
      expect((e as Error).message).toMatch(/user [xyz]/);
    }
    expect(() => sumSubtrees(tree([['s', 's']]), values([]))).toThrow(/user s/);
  });

  it('exact integers; a fraction, a negative or an unsafe sum is refused', () => {
    expect(() => sumSubtrees(tree([['a', null]]), values([['a', 1.5]]))).toThrow(ChainSalesError);
    expect(() => sumSubtrees(tree([['a', null]]), values([['a', -1]]))).toThrow(ChainSalesError);
    const big = Number.MAX_SAFE_INTEGER;
    expect(() => sumSubtrees(tree([['a', null], ['b', 'a']]), values([['a', big], ['b', 1]]))).toThrow(/too large/);
  });
});
