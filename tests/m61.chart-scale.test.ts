import { describe, it, expect } from 'vitest';
import {
  barPath,
  formatCompactCount,
  formatCompactRupees,
  nearestIndex,
  niceTicks,
  pointPositions,
  thinLabels,
} from '../lib/charts/scale';
import { CHART } from '../lib/charts/spec';

/**
 * M6.1 B3 — chart scale helpers (UX spec §4.4). Pure, so tested in node:
 * nice ticks, the en-IN compact axis labels (thousand, lakh, crore), label
 * thinning that always keeps the first and last label, and the nearest-bucket
 * lookup behind the crosshair.
 */

describe('niceTicks', () => {
  it('runs from 0 to a clean maximum that covers the data', () => {
    expect(niceTicks(37)).toEqual({ ticks: [0, 10, 20, 30, 40], max: 40 });
    expect(niceTicks(100)).toEqual({ ticks: [0, 25, 50, 75, 100], max: 100 });
    expect(niceTicks(4_120_000)).toEqual({ ticks: [0, 2_000_000, 4_000_000, 6_000_000], max: 6_000_000 });
  });

  it('never gives fractional steps (counts stay whole)', () => {
    expect(niceTicks(3)).toEqual({ ticks: [0, 1, 2, 3], max: 3 });
    expect(niceTicks(1)).toEqual({ ticks: [0, 1], max: 1 });
  });

  it('an all-zero (or invalid) series still gets an axis, drawn on the baseline', () => {
    expect(niceTicks(0)).toEqual({ ticks: [0, 1], max: 1 });
    expect(niceTicks(-5)).toEqual({ ticks: [0, 1], max: 1 });
    expect(niceTicks(Number.NaN)).toEqual({ ticks: [0, 1], max: 1 });
  });

  it.each([1, 7, 99, 101, 999, 31_200, 4_12_300_00, 9_99_99_999])('covers %i with at most 6 ticks, starting at 0', (max) => {
    const { ticks, max: top } = niceTicks(max);
    expect(ticks[0]).toBe(0);
    expect(top).toBeGreaterThanOrEqual(max);
    expect(ticks[ticks.length - 1]).toBe(top);
    expect(ticks.length).toBeLessThanOrEqual(6);
  });
});

describe('compact Indian axis labels', () => {
  it.each([
    [0, '₹0'],
    [95_000, '₹950'], // ₹950
    [1_50_000, '₹1.5k'], // ₹1,500
    [20_00_000, '₹20k'], // ₹20,000
    [1_20_00_000, '₹1.2L'], // ₹1,20,000 — one lakh twenty thousand
    [50_00_00_000, '₹50L'], // ₹50,00,000
    [3_40_00_00_000, '₹3.4Cr'], // ₹3.4 crore
    [99_99_900, '₹1L'], // ₹99,999 rounds up into the next unit, never "₹100k"
    [-2_50_000, '-₹2.5k'],
  ])('%i paise → %s', (paise, label) => {
    expect(formatCompactRupees(paise)).toBe(label);
  });

  it.each([
    [0, '0'],
    [950, '950'],
    [1_234, '1.2k'],
    [1_00_000, '1L'],
    [2_50_00_000, '2.5Cr'],
    [99_999, '1L'],
  ])('count %i → %s', (n, label) => {
    expect(formatCompactCount(n)).toBe(label);
  });
});

describe('thinLabels', () => {
  it('keeps every label when they fit', () => {
    expect(thinLabels(5, 12)).toEqual([0, 1, 2, 3, 4]);
    expect(thinLabels(1, 6)).toEqual([0]);
    expect(thinLabels(0, 6)).toEqual([]);
  });

  it('thins 30 daily labels on mobile, keeping the first and last', () => {
    // B5 (B4 polish i): changed from [0, 6, 12, 18, 24, 29] — label 24 sat
    // only 5 points before the right-aligned last label and overlapped it.
    expect(thinLabels(30, 6)).toEqual([0, 6, 12, 18, 29]);
    expect(thinLabels(31, 6)).toEqual([0, 6, 12, 18, 24, 30]);
  });

  it('the forced last label never sits closer than one full step to the label before it (polish i)', () => {
    for (let count = 2; count <= 400; count += 1) {
      for (const budget of [3, CHART.maxXLabelsMobile, CHART.maxXLabelsDesktop]) {
        const kept = thinLabels(count, budget);
        if (kept.length < 2 || count <= budget) continue;
        const step = Math.ceil((count - 1) / (budget - 1));
        expect(kept[kept.length - 1] - kept[kept.length - 2], `count ${count}, budget ${budget}`).toBeGreaterThanOrEqual(step);
      }
    }
  });

  it('drops a label that would crowd the last one', () => {
    expect(thinLabels(27, 6)).toEqual([0, 6, 12, 18, 26]);
  });

  it('for any length and budget: first and last kept, ascending, within budget', () => {
    for (let count = 2; count <= 400; count += 7) {
      for (const budget of [2, 3, CHART.maxXLabelsMobile, CHART.maxXLabelsDesktop]) {
        const kept = thinLabels(count, budget);
        expect(kept[0]).toBe(0);
        expect(kept[kept.length - 1]).toBe(count - 1);
        expect(kept.length).toBeLessThanOrEqual(budget);
        for (let i = 1; i < kept.length; i += 1) expect(kept[i]).toBeGreaterThan(kept[i - 1]);
      }
    }
  });
});

describe('nearest-bucket lookup', () => {
  const xs = [0, 10, 20];

  it('finds the nearest position; a tie goes to the earlier bucket', () => {
    expect(nearestIndex(4, xs)).toBe(0);
    expect(nearestIndex(5, xs)).toBe(0);
    expect(nearestIndex(6, xs)).toBe(1);
    expect(nearestIndex(16, xs)).toBe(2);
  });

  it('clamps outside the plot and handles an empty chart', () => {
    expect(nearestIndex(-30, xs)).toBe(0);
    expect(nearestIndex(999, xs)).toBe(2);
    expect(nearestIndex(5, [])).toBeNull();
  });

  it('point positions are evenly spaced; one point sits in the middle', () => {
    expect(pointPositions(3, 0, 100)).toEqual([0, 50, 100]);
    expect(pointPositions(1, 0, 100)).toEqual([50]);
    expect(pointPositions(0, 0, 100)).toEqual([]);
  });
});

describe('bar paths (rounded data end, square baseline)', () => {
  it('a vertical bar starts and ends on the baseline', () => {
    const d = barPath('vertical', 200, 10, 24, 100, CHART.barRadius);
    expect(d.startsWith('M10,200 ')).toBe(true);
    expect(d.endsWith('L34,200 Z')).toBe(true);
    expect(d).toContain('Q10,100 14,100'); // the rounded top-left corner
  });

  it('a horizontal bar starts and ends on the baseline', () => {
    const d = barPath('horizontal', 0, 30, 16, 80, CHART.barRadius);
    expect(d.startsWith('M0,30 ')).toBe(true);
    expect(d.endsWith('L0,46 Z')).toBe(true);
  });

  it('a zero bar draws nothing; the radius never exceeds half the thickness or the length', () => {
    expect(barPath('vertical', 200, 10, 24, 0, 4)).toBe('');
    expect(barPath('vertical', 200, 10, 24, 2, 4)).toContain('Q10,198 12,198');
  });

  it('the geometry constants match the spec (UX §4.4)', () => {
    expect(CHART.lineWidth).toBe(2);
    expect(CHART.markerRadius).toBeGreaterThanOrEqual(4);
    expect(CHART.barMaxThickness).toBe(24);
    expect(CHART.barRadius).toBe(4);
    expect(CHART.barGap).toBe(2);
    expect(CHART.hitMin).toBeGreaterThanOrEqual(24);
  });
});
