import { describe, it, expect } from 'vitest';
import {
  DAY_MS,
  IST_OFFSET_MS,
  MAX_RANGE_DAYS,
  PRESETS,
  addDays,
  bucketKey,
  bucketLabel,
  buckets,
  daysInclusive,
  defaultGranularity,
  formatDateSpan,
  isGranularity,
  istDateOf,
  istDayStartMillis,
  makeRange,
  mondayOf,
  parseIsoDate,
  presetRange,
  previousRange,
  rangeStamp,
  shiftBuckets,
  validateRange,
  type ReportRange,
} from '../lib/reports/range';

/**
 * M6.1 B1 — report ranges in IST (plan §5.1 R1, §6, Q7).
 *
 * The bug these pin is the UTC day: 23:30 IST on 30 September is 18:00 UTC
 * the same day, but 00:15 IST on 1 October is still 30 September in UTC. A
 * server that buckets by its own (UTC) date would put that order in the wrong
 * day, and "Today" would show yesterday for the first five and a half hours.
 */

const utc = (iso: string) => Date.parse(iso);

describe('IST boundaries', () => {
  it('23:30 IST (18:00 UTC) is still that IST day', () => {
    expect(istDateOf(utc('2026-09-30T18:00:00Z'))).toBe('2026-09-30');
  });

  it('the IST day turns over at 18:30 UTC, to the millisecond', () => {
    expect(istDateOf(utc('2026-09-30T18:29:59.999Z'))).toBe('2026-09-30');
    expect(istDateOf(utc('2026-09-30T18:30:00.000Z'))).toBe('2026-10-01');
  });

  it('00:15 IST on 1 Oct is 1 Oct even though UTC still says 30 Sep', () => {
    const t = utc('2026-09-30T18:45:00Z');
    expect(new Date(t).toISOString().slice(0, 10)).toBe('2026-09-30');
    expect(istDateOf(t)).toBe('2026-10-01');
  });

  it('00:00 IST is 18:30 UTC the day before', () => {
    expect(istDayStartMillis('2026-10-01')).toBe(utc('2026-09-30T18:30:00Z'));
    expect(istDayStartMillis('2026-01-01')).toBe(utc('2025-12-31T18:30:00Z'));
  });

  it('the offset is a fixed 5h30 (India has no daylight saving)', () => {
    expect(IST_OFFSET_MS).toBe(19_800_000);
    for (const date of ['2026-01-15', '2026-03-29', '2026-07-01', '2026-10-25', '2026-12-31']) {
      expect(istDayStartMillis(addDays(date, 1)) - istDayStartMillis(date)).toBe(DAY_MS);
    }
  });
});

describe('parseIsoDate', () => {
  it('accepts real calendar dates, including 29 Feb in a leap year', () => {
    expect(parseIsoDate('2026-09-30')).toEqual({ y: 2026, m: 9, d: 30 });
    expect(parseIsoDate('2028-02-29')).toEqual({ y: 2028, m: 2, d: 29 });
  });

  it.each(['2026-02-29', '2026-02-30', '2026-13-01', '2026-00-10', '2026-9-1', '2026-09-30T00:00', '', ' 2026-09-30', 20260930, null])(
    'refuses %j',
    (value) => {
      expect(parseIsoDate(value)).toBeNull();
    }
  );
});

describe('presets, as of a moment in IST', () => {
  // 00:15 IST on Thu 1 Oct 2026 — still 30 Sep in UTC.
  const justAfterMidnight = utc('2026-09-30T18:45:00Z');
  // 23:30 IST on Wed 30 Sep 2026.
  const lateEvening = utc('2026-09-30T18:00:00Z');

  const dates = (r: ReportRange) => [r.from, r.to, r.days];

  it('Today follows the IST date, not the UTC date', () => {
    expect(dates(presetRange('today', justAfterMidnight))).toEqual(['2026-10-01', '2026-10-01', 1]);
    expect(dates(presetRange('today', lateEvening))).toEqual(['2026-09-30', '2026-09-30', 1]);
  });

  it('Today is the half-open day [00:00 IST, next 00:00 IST)', () => {
    const r = presetRange('today', justAfterMidnight);
    expect(r.fromMillis).toBe(utc('2026-09-30T18:30:00Z'));
    expect(r.toMillis).toBe(utc('2026-10-01T18:30:00Z'));
  });

  it('Last 7 / 30 / 90 days end today and include it', () => {
    expect(dates(presetRange('last7', lateEvening))).toEqual(['2026-09-24', '2026-09-30', 7]);
    expect(dates(presetRange('last30', lateEvening))).toEqual(['2026-09-01', '2026-09-30', 30]);
    expect(dates(presetRange('last90', lateEvening))).toEqual(['2026-07-03', '2026-09-30', 90]);
  });

  it('This month / Last month switch at IST midnight on the 1st', () => {
    expect(dates(presetRange('thisMonth', lateEvening))).toEqual(['2026-09-01', '2026-09-30', 30]);
    expect(dates(presetRange('thisMonth', justAfterMidnight))).toEqual(['2026-10-01', '2026-10-01', 1]);
    expect(dates(presetRange('lastMonth', justAfterMidnight))).toEqual(['2026-09-01', '2026-09-30', 30]);
    expect(dates(presetRange('lastMonth', lateEvening))).toEqual(['2026-08-01', '2026-08-31', 31]);
  });

  it('Last month in January is December of the year before', () => {
    // 00:10 IST on 1 Jan 2027 (31 Dec 2026 in UTC).
    const newYear = utc('2026-12-31T18:40:00Z');
    expect(dates(presetRange('lastMonth', newYear))).toEqual(['2026-12-01', '2026-12-31', 31]);
    expect(dates(presetRange('thisYear', newYear))).toEqual(['2027-01-01', '2027-01-01', 1]);
  });

  it('Last month handles February, in and out of a leap year', () => {
    expect(dates(presetRange('lastMonth', utc('2026-03-10T06:00:00Z')))).toEqual(['2026-02-01', '2026-02-28', 28]);
    expect(dates(presetRange('lastMonth', utc('2028-03-10T06:00:00Z')))).toEqual(['2028-02-01', '2028-02-29', 29]);
  });

  it('This year starts on 1 January', () => {
    expect(dates(presetRange('thisYear', lateEvening))).toEqual(['2026-01-01', '2026-09-30', 273]);
  });

  it('This financial year starts on 1 April (the year before, from January to March)', () => {
    expect(dates(presetRange('thisFy', lateEvening))).toEqual(['2026-04-01', '2026-09-30', 183]);
    expect(presetRange('thisFy', utc('2027-02-15T06:00:00Z')).from).toBe('2026-04-01');
    // 00:05 IST on 1 Apr 2027 (31 Mar in UTC) is the first day of FY 2027–28.
    expect(dates(presetRange('thisFy', utc('2027-03-31T18:35:00Z')))).toEqual(['2027-04-01', '2027-04-01', 1]);
  });

  it('every preset is valid against the same moment', () => {
    for (const { id } of PRESETS) {
      const r = presetRange(id, justAfterMidnight);
      expect(validateRange(r.from, r.to, justAfterMidnight)).toEqual({ ok: true, range: r });
    }
  });
});

describe('validateRange', () => {
  const now = utc('2026-09-30T18:00:00Z'); // 23:30 IST, 30 Sep

  it('accepts a range ending today', () => {
    const result = validateRange('2026-09-01', '2026-09-30', now);
    expect(result).toEqual({ ok: true, range: makeRange('2026-09-01', '2026-09-30') });
  });

  it('accepts a single day', () => {
    expect(validateRange('2026-09-30', '2026-09-30', now).ok).toBe(true);
  });

  it('refuses an end date after today in IST', () => {
    expect(validateRange('2026-09-01', '2026-10-01', now)).toMatchObject({ ok: false, code: 'RANGE_IN_FUTURE' });
  });

  it('uses the IST "today": 1 Oct is allowed at 00:30 IST, while UTC still says 30 Sep', () => {
    const halfPastMidnight = utc('2026-09-30T19:00:00Z');
    expect(validateRange('2026-10-01', '2026-10-01', halfPastMidnight).ok).toBe(true);
    expect(validateRange('2026-10-02', '2026-10-02', halfPastMidnight)).toMatchObject({ code: 'RANGE_IN_FUTURE' });
  });

  it('refuses from after to', () => {
    expect(validateRange('2026-09-10', '2026-09-09', now)).toMatchObject({ ok: false, code: 'RANGE_INVERTED' });
  });

  it(`allows exactly ${MAX_RANGE_DAYS} days and refuses ${MAX_RANGE_DAYS + 1}`, () => {
    const later = utc('2029-06-01T06:00:00Z');
    // 2028 is a leap year: 1 Jan – 31 Dec is 366 days.
    expect(validateRange('2028-01-01', '2028-12-31', later)).toMatchObject({ ok: true, range: { days: 366 } });
    expect(validateRange('2027-12-31', '2028-12-31', later)).toMatchObject({ ok: false, code: 'RANGE_TOO_LONG' });
    expect(validateRange('2025-09-30', '2026-09-30', now)).toMatchObject({ ok: true, range: { days: 366 } });
    expect(validateRange('2025-09-29', '2026-09-30', now)).toMatchObject({ ok: false, code: 'RANGE_TOO_LONG' });
  });

  it.each([
    ['2026-02-30', '2026-03-01'],
    ['2026-09-01', 'yesterday'],
    [undefined, '2026-09-30'],
    ['2026-09-01', 1727740800000],
  ])('refuses malformed input %j → %j', (from, to) => {
    expect(validateRange(from, to, now)).toMatchObject({ ok: false, code: 'INVALID_DATE' });
  });
});

describe('default granularity', () => {
  it('≤ 31 days → day, ≤ 120 → week, beyond → month', () => {
    expect(defaultGranularity(1)).toBe('day');
    expect(defaultGranularity(31)).toBe('day');
    expect(defaultGranularity(32)).toBe('week');
    expect(defaultGranularity(120)).toBe('week');
    expect(defaultGranularity(121)).toBe('month');
    expect(defaultGranularity(366)).toBe('month');
  });

  it('isGranularity accepts only the three values', () => {
    expect(['day', 'week', 'month'].every(isGranularity)).toBe(true);
    expect(isGranularity('year')).toBe(false);
    expect(isGranularity(undefined)).toBe(false);
  });
});

describe('buckets', () => {
  it('weeks start on Monday, by the IST date', () => {
    // Sun 4 Oct 2026, 23:30 IST.
    expect(bucketKey(utc('2026-10-04T18:00:00Z'), 'week')).toBe('2026-09-28');
    // Mon 5 Oct 2026, 00:00 IST — which is Sunday 18:30 in UTC.
    expect(bucketKey(utc('2026-10-04T18:30:00Z'), 'week')).toBe('2026-10-05');
    expect(mondayOf('2026-10-05')).toBe('2026-10-05');
    expect(mondayOf('2026-10-11')).toBe('2026-10-05');
  });

  it('day and month keys use the IST date', () => {
    expect(bucketKey(utc('2026-09-30T18:00:00Z'), 'day')).toBe('2026-09-30');
    expect(bucketKey(utc('2026-09-30T18:30:00Z'), 'day')).toBe('2026-10-01');
    // The year turns at 18:30 UTC on 31 Dec.
    expect(bucketKey(utc('2025-12-31T18:29:59Z'), 'month')).toBe('2025-12');
    expect(bucketKey(utc('2025-12-31T18:30:00Z'), 'month')).toBe('2026-01');
  });

  it('labels', () => {
    expect(bucketLabel('2026-09-30', 'day')).toBe('30 Sep');
    expect(bucketLabel('2026-09-28', 'week')).toBe('28 Sep');
    expect(bucketLabel('2026-01', 'month')).toBe('Jan 2026');
    expect(formatDateSpan('2026-09-30', '2026-09-30')).toBe('30 Sep 2026');
    expect(formatDateSpan('2026-09-01', '2026-09-30')).toBe('1 – 30 Sep 2026');
    expect(formatDateSpan('2026-09-28', '2026-10-04')).toBe('28 Sep – 4 Oct 2026');
    expect(formatDateSpan('2026-12-28', '2027-01-03')).toBe('28 Dec 2026 – 3 Jan 2027');
  });

  it('month buckets across the year end, clipped to the range', () => {
    const b = buckets(makeRange('2025-11-15', '2026-02-10'), 'month');
    expect(b.map((x) => x.key)).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
    expect(b.map((x) => x.label)).toEqual(['Nov 2025', 'Dec 2025', 'Jan 2026', 'Feb 2026']);
    expect(b[0]).toMatchObject({ from: '2025-11-15', to: '2025-11-30', rangeLabel: '15 – 30 Nov 2025' });
    expect(b[1]).toMatchObject({ from: '2025-12-01', to: '2025-12-31' });
    expect(b[3]).toMatchObject({ from: '2026-02-01', to: '2026-02-10' });
  });

  it('week buckets: the first and last are clipped to the range', () => {
    // Wed 30 Sep – Tue 13 Oct 2026.
    const b = buckets(makeRange('2026-09-30', '2026-10-13'), 'week');
    expect(b.map((x) => [x.key, x.from, x.to])).toEqual([
      ['2026-09-28', '2026-09-30', '2026-10-04'],
      ['2026-10-05', '2026-10-05', '2026-10-11'],
      ['2026-10-12', '2026-10-12', '2026-10-13'],
    ]);
  });

  it('day buckets: one per day, empty days included', () => {
    const b = buckets(makeRange('2026-09-28', '2026-10-02'), 'day');
    expect(b.map((x) => x.key)).toEqual(['2026-09-28', '2026-09-29', '2026-09-30', '2026-10-01', '2026-10-02']);
  });

  it.each(['day', 'week', 'month'] as const)('%s buckets tile [fromMillis, toMillis) with no gap or overlap', (g) => {
    const r = makeRange('2025-10-01', '2026-09-30');
    const b = buckets(r, g);
    expect(b[0].startMillis).toBe(r.fromMillis);
    expect(b[b.length - 1].endMillis).toBe(r.toMillis);
    for (let i = 1; i < b.length; i += 1) expect(b[i].startMillis).toBe(b[i - 1].endMillis);
    expect(new Set(b.map((x) => x.key)).size).toBe(b.length);
  });

  it('a full year has 365 days, 53 week buckets and 12 months', () => {
    const r = makeRange('2025-10-01', '2026-09-30');
    expect(buckets(r, 'day')).toHaveLength(365);
    expect(buckets(r, 'week')).toHaveLength(53);
    expect(buckets(r, 'month')).toHaveLength(12);
  });
});

describe('previous period', () => {
  it('the same length, ending the day before', () => {
    const p = previousRange(makeRange('2026-09-01', '2026-09-30'));
    expect([p.from, p.to, p.days]).toEqual(['2026-08-02', '2026-08-31', 30]);
    expect(p.toMillis).toBe(istDayStartMillis('2026-09-01'));
  });

  it('Today compares with yesterday', () => {
    const p = previousRange(makeRange('2026-10-01', '2026-10-01'));
    expect([p.from, p.to]).toEqual(['2026-09-30', '2026-09-30']);
  });

  it('crosses the year end', () => {
    const p = previousRange(makeRange('2026-01-01', '2026-01-10'));
    expect([p.from, p.to, p.days]).toEqual(['2025-12-22', '2025-12-31', 10]);
  });

  it('a 366-day range gets a 366-day comparison', () => {
    const p = previousRange(makeRange('2028-01-01', '2028-12-31'));
    expect(p.days).toBe(366);
    expect(p.to).toBe('2027-12-31');
  });
});

describe('helpers', () => {
  it('daysInclusive and addDays', () => {
    expect(daysInclusive('2026-09-30', '2026-09-30')).toBe(1);
    expect(daysInclusive('2026-02-01', '2026-03-01')).toBe(29);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
  });

  it('rangeStamp for file names', () => {
    expect(rangeStamp(makeRange('2026-09-01', '2026-09-30'))).toBe('2026-09-01_2026-09-30');
  });
});

describe('partial buckets and the aligned previous period (B2)', () => {
  it('marks clipped weeks and months as partial, full ones and days as not', () => {
    const weeks = buckets(makeRange('2026-09-30', '2026-10-13'), 'week');
    expect(weeks.map((b) => b.partial)).toEqual([true, false, true]);
    const months = buckets(makeRange('2025-11-15', '2026-02-10'), 'month');
    expect(months.map((b) => b.partial)).toEqual([true, false, false, true]);
    expect(buckets(makeRange('2026-09-01', '2026-09-30'), 'month').map((b) => b.partial)).toEqual([false]);
    expect(buckets(makeRange('2026-09-28', '2026-10-02'), 'day').every((b) => !b.partial)).toBe(true);
  });

  it.each(['day', 'week', 'month'] as const)('%s: shifted buckets tile previousRange exactly, one for one', (g) => {
    const r = makeRange('2026-09-01', '2026-09-30');
    const current = buckets(r, g);
    const shifted = shiftBuckets(current, r.days);
    const p = previousRange(r);
    expect(shifted).toHaveLength(current.length);
    expect(shifted[0].startMillis).toBe(p.fromMillis);
    expect(shifted[shifted.length - 1].endMillis).toBe(p.toMillis);
    for (let i = 1; i < shifted.length; i += 1) expect(shifted[i].startMillis).toBe(shifted[i - 1].endMillis);
  });

  it('a shifted bucket is keyed and labelled by its own first date', () => {
    const r = makeRange('2026-09-07', '2026-09-13'); // one full week, Mon–Sun
    const [b] = shiftBuckets(buckets(r, 'week'), r.days);
    expect(b).toMatchObject({ key: '2026-08-31', label: '31 Aug', from: '2026-08-31', to: '2026-09-06', partial: false });
    const r30 = makeRange('2026-09-07', '2026-10-06');
    const s = shiftBuckets(buckets(r30, 'week'), r30.days);
    expect(s[0]).toMatchObject({ key: '2026-08-08', from: '2026-08-08', to: '2026-08-14', rangeLabel: '8 – 14 Aug 2026' });
  });
});
