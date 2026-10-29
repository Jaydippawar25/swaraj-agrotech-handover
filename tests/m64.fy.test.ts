import { describe, it, expect } from 'vitest';
import {
  completedFysOf,
  fyLabel,
  fyOf,
  fyRange,
  fyRangeLabel,
  fyStartYear,
  isCompletedFy,
  isFyId,
  lastCompletedFy,
  previousFy,
} from '../lib/fy';
import { fyOfMillis, yearTotalsId } from '../lib/delivery-stats-rules.mjs';

/** M6.4 E4 — financial years, 1 April to 31 March in IST (decision 4; plan §6.1). Pure. */

const IST = (5 * 60 + 30) * 60 * 1000;
/** A wall-clock time in IST, as epoch millis. */
const ist = (y: number, m: number, d: number, h = 0, min = 0, s = 0, ms = 0) => Date.UTC(y, m - 1, d, h, min, s, ms) - IST;

describe('the IST boundary', () => {
  it('31 Mar 23:59:59.999 IST is the old year; 1 Apr 00:00 IST is the new one', () => {
    expect(fyOf(ist(2026, 3, 31, 23, 59, 59, 999))).toBe('FY2025-26');
    expect(fyOf(ist(2026, 4, 1))).toBe('FY2026-27');
    // 1 Apr 00:00 IST is still 31 Mar in UTC.
    expect(new Date(ist(2026, 4, 1)).getUTCDate()).toBe(31);
  });

  it('January to March belong to the year that started the April before', () => {
    expect(fyOf(ist(2027, 1, 15))).toBe('FY2026-27');
    expect(fyOf(ist(2026, 12, 31, 23, 59))).toBe('FY2026-27');
    expect(fyOf(ist(2099, 6, 1))).toBe('FY2099-00');
  });

  it('the shared copy is the one the delivery hook and the backfill use', () => {
    expect(fyOf(ist(2025, 9, 1))).toBe(fyOfMillis(ist(2025, 9, 1)));
    expect(yearTotalsId('FY2025-26', 's1')).toBe('FY2025-26_s1');
  });

  it('the range is [1 Apr 00:00 IST, next 1 Apr 00:00 IST)', () => {
    expect(fyRange('FY2025-26')).toEqual({ startMillis: ist(2025, 4, 1), endMillis: ist(2026, 4, 1) });
    expect(fyOf(fyRange('FY2025-26').endMillis - 1)).toBe('FY2025-26');
    expect(fyOf(fyRange('FY2025-26').endMillis)).toBe('FY2026-27');
  });
});

describe('ids and labels', () => {
  it('well-formed ids only, with consecutive years', () => {
    expect(isFyId('FY2025-26')).toBe(true);
    expect(isFyId('FY2099-00')).toBe(true);
    for (const bad of ['FY2025-27', '2025-26', 'FY25-26', 'fy2025-26', 'FY2025-26 ', '2026-09', 2025, null]) expect(isFyId(bad)).toBe(false);
    expect(fyStartYear('FY2025-26')).toBe(2025);
    expect(() => fyStartYear('2026-09')).toThrow();
  });

  it('labels with an en dash', () => {
    expect(fyLabel('FY2025-26')).toBe('FY 2025–26');
    expect(fyRangeLabel('FY2025-26')).toBe('1 Apr 2025 – 31 Mar 2026');
    expect(previousFy('FY2026-27')).toBe('FY2025-26');
    expect(previousFy('FY2000-01')).toBe('FY1999-00');
  });
});

describe('completed years', () => {
  const now = ist(2026, 10, 25, 12);

  it('a year is completed once its 31 March has passed in IST', () => {
    expect(isCompletedFy('FY2025-26', now)).toBe(true);
    expect(isCompletedFy('FY2026-27', now)).toBe(false);
    expect(isCompletedFy('FY2027-28', now)).toBe(false);
    expect(isCompletedFy('FY2025-26', ist(2026, 3, 31, 23, 59, 59, 999))).toBe(false);
    expect(isCompletedFy('FY2025-26', ist(2026, 4, 1))).toBe(true);
    expect(isCompletedFy('junk', now)).toBe(false);
    expect(lastCompletedFy(now)).toBe('FY2025-26');
  });

  it('the list: completed only, each once, newest first (Q29)', () => {
    expect(completedFysOf(['FY2024-25', 'FY2026-27', 'FY2025-26', 'FY2025-26', 'junk'], now)).toEqual(['FY2025-26', 'FY2024-25']);
    expect(completedFysOf([], now)).toEqual([]);
  });
});
