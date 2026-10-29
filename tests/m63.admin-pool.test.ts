import { describe, it, expect } from 'vitest';
import {
  DEFAULT_SETTINGS,
  MAX_NET_PROFIT_PAISE,
  bpToPercent,
  completedMonths,
  isCompletedMonth,
  isSpecialAdmin,
  monthLabel,
  percentToBp,
  poolMaths,
  rupeesToPaise,
  storedSettings,
  validateSettings,
  type PoolSettings,
} from '../lib/admin-pool/config';

/** M6.3 D6 — the Special admin pool's pure rules (plan B1–B3, Q3a, Q4a; SI-24). */

const settings = (over: Partial<PoolSettings> = {}): PoolSettings => ({ ...DEFAULT_SETTINGS, manual: [], ...over });
const entry = (uid: string, action: 'include' | 'exclude') => ({ uid, action, reason: 'Because', at: '2026-10-01T00:00:00.000Z', by: 'sa' });

describe('settings validation', () => {
  // M6.4 E4 (pre-approved, plan §6.2): the settings shape is the yearly one.
  it('the defaults: 10% of the year, ₹1 of chain sales, five bands of 20%', () => {
    expect(DEFAULT_SETTINGS).toMatchObject({ poolBp: 1000, minChainSalesPaise: 100, bandsConfirmed: false, manual: [] });
    expect(DEFAULT_SETTINGS.bands.map((b) => b.allocationBp)).toEqual([2000, 2000, 2000, 2000, 2000]);
    expect(validateSettings(DEFAULT_SETTINGS)).toEqual({ ok: true, settings: DEFAULT_SETTINGS });
  });

  it.each([
    ['poolBp 0', { poolBp: 0 }, 'poolBp'],
    ['poolBp over 10000', { poolBp: 10001 }, 'poolBp'],
    ['fractional bp', { poolBp: 600.5 }, 'poolBp'],
    ['negative threshold', { minChainSalesPaise: -100 }, 'minChainSalesPaise'],
    ['paise in the threshold', { minChainSalesPaise: 150 }, 'minChainSalesPaise'],
  ])('refuses %s', (_name, over, field) => {
    const r = validateSettings({ ...DEFAULT_SETTINGS, ...over });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.fieldErrors)).toContain(field);
  });

  it('a threshold of ₹0 is allowed', () => {
    expect(validateSettings({ ...DEFAULT_SETTINGS, minChainSalesPaise: 0 }).ok).toBe(true);
  });

  it('the hand list: one entry per person, a 1–200 reason (trimmed), include or exclude', () => {
    expect(validateSettings({ ...DEFAULT_SETTINGS, manual: [entry('a', 'include'), entry('a', 'exclude')] }).ok).toBe(false);
    expect(validateSettings({ ...DEFAULT_SETTINGS, manual: [{ ...entry('a', 'include'), reason: '  ' }] }).ok).toBe(false);
    expect(validateSettings({ ...DEFAULT_SETTINGS, manual: [{ ...entry('a', 'include'), reason: 'x'.repeat(201) }] }).ok).toBe(false);
    expect(validateSettings({ ...DEFAULT_SETTINGS, manual: [{ ...entry('a', 'include'), action: 'maybe' }] }).ok).toBe(false);
    const ok = validateSettings({ ...DEFAULT_SETTINGS, manual: [{ ...entry('a', 'include'), reason: '  Founding partner ' }] });
    expect(ok.ok && ok.settings.manual[0].reason).toBe('Founding partner');
  });

  it('stored settings fall back to the defaults when missing or invalid; the monthly fields are ignored', () => {
    expect(storedSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(storedSettings({ poolBp: 700 })).toMatchObject({ poolBp: 700, minChainSalesPaise: 100 });
    expect(storedSettings({ poolBp: 'x' })).toEqual(DEFAULT_SETTINGS);
    expect(storedSettings({ minBp: 600, maxBp: 800, minLifetimeSalesPaise: 10_000_000 })).toEqual(DEFAULT_SETTINGS);
  });
});

describe('isSpecialAdmin (plan B2)', () => {
  const both = { roles: ['admin', 'client'], status: 'active' };
  // M6.4 E4 (pre-approved): eligibility is on the year's chain sales.
  const rule = DEFAULT_SETTINGS.minChainSalesPaise;

  it('admin + client, active, at or above the sales rule', () => {
    expect(isSpecialAdmin('u', both, rule, settings())).toEqual({ eligible: true, why: 'rule' });
    expect(isSpecialAdmin('u', both, rule - 1, settings())).toEqual({ eligible: false });
  });

  it('needs both roles, and never the superadmin', () => {
    expect(isSpecialAdmin('u', { roles: ['admin'], status: 'active' }, rule, settings()).eligible).toBe(false);
    expect(isSpecialAdmin('u', { roles: ['client'], status: 'active' }, rule, settings()).eligible).toBe(false);
    expect(isSpecialAdmin('u', { roles: ['superadmin', 'admin', 'client'], status: 'active' }, rule, settings()).eligible).toBe(false);
  });

  it('an inactive (suspended, or unknown status) user is never eligible', () => {
    expect(isSpecialAdmin('u', { ...both, status: 'suspended' }, rule, settings()).eligible).toBe(false);
    expect(isSpecialAdmin('u', { roles: both.roles }, rule, settings()).eligible).toBe(false);
    expect(isSpecialAdmin('u', null, rule, settings()).eligible).toBe(false);
  });

  it('a manual include admits someone below the rule; a manual exclude always wins', () => {
    expect(isSpecialAdmin('u', both, 0, settings({ manual: [entry('u', 'include')] }))).toEqual({ eligible: true, why: 'manual' });
    expect(isSpecialAdmin('u', both, rule * 10, settings({ manual: [entry('u', 'exclude')] }))).toEqual({ eligible: false });
    // The include doesn't override the role or status checks.
    expect(isSpecialAdmin('u', { roles: ['admin'], status: 'active' }, 0, settings({ manual: [entry('u', 'include')] })).eligible).toBe(false);
  });
});

describe('percentages in basis points', () => {
  it.each([
    ['6', 600],
    ['6.5', 650],
    ['6.50', 650],
    ['0.01', 1],
    ['100', 10000],
    [' 7.25 ', 725],
  ])('%s → %i bp', (text, bp) => {
    expect(percentToBp(text)).toEqual({ ok: true, value: bp });
  });

  it('refuses more than 2 decimals, zero, over 100, and junk', () => {
    expect(percentToBp('6.505')).toEqual({ ok: false, error: 'Use at most 2 decimal places.' });
    for (const bad of ['0', '0.00', '100.01', '101', '-1', 'six', '', '6,5']) expect(percentToBp(bad).ok).toBe(false);
  });

  it('back to text with two decimals', () => {
    expect(bpToPercent(650)).toBe('6.50');
    expect(bpToPercent(600)).toBe('6.00');
    expect(bpToPercent(1)).toBe('0.01');
  });
});

describe('whole rupees for the net profit', () => {
  it('commas accepted; > 0; at most ₹1,000 crore', () => {
    expect(rupeesToPaise('12,50,000')).toEqual({ ok: true, value: 125_000_000 });
    expect(rupeesToPaise('10,00,00,00,000')).toEqual({ ok: true, value: MAX_NET_PROFIT_PAISE });
    expect(rupeesToPaise('10000000001')).toEqual({ ok: false, error: 'Enter an amount up to ₹1,000 crore.' });
    expect(rupeesToPaise('0')).toEqual({ ok: false, error: 'Enter an amount above ₹0.' });
    expect(rupeesToPaise('100.50')).toEqual({ ok: false, error: 'Enter whole rupees, no paise.' });
    expect(rupeesToPaise('abc').ok).toBe(false);
  });
});

describe('poolMaths (plan B3, Q4a)', () => {
  it('equal shares in whole paise; the remainder stays with the company', () => {
    // ₹10,000 at 6.5% = ₹650 = 65,000 paise, over 3 admins.
    expect(poolMaths(1_000_000, 650, 3)).toEqual({ poolPaise: 65_000, sharePaise: 21_666, remainderPaise: 2, payTotalPaise: 64_998 });
  });

  it('n = 1 takes the whole pool; n = 0 pays nothing', () => {
    expect(poolMaths(1_000_000, 650, 1)).toEqual({ poolPaise: 65_000, sharePaise: 65_000, remainderPaise: 0, payTotalPaise: 65_000 });
    expect(poolMaths(1_000_000, 650, 0)).toEqual({ poolPaise: 65_000, sharePaise: 0, remainderPaise: 65_000, payTotalPaise: 0 });
  });

  it('floors the pool, never rounds up', () => {
    expect(poolMaths(333, 650, 1).poolPaise).toBe(21); // 21.645 paise → 21
  });

  it('stays exact at the ceiling, even at 100%', () => {
    expect(poolMaths(MAX_NET_PROFIT_PAISE, 10000, 7)).toEqual({
      poolPaise: MAX_NET_PROFIT_PAISE,
      sharePaise: 142_857_142_857,
      remainderPaise: 1,
      payTotalPaise: 999_999_999_999,
    });
    const r = poolMaths(MAX_NET_PROFIT_PAISE, 799, 200);
    for (const v of Object.values(r)) expect(Number.isSafeInteger(v)).toBe(true);
    expect(r.payTotalPaise + r.remainderPaise).toBe(r.poolPaise);
  });

  it('refuses fractions and negatives', () => {
    expect(() => poolMaths(10.5, 650, 1)).toThrow();
    expect(() => poolMaths(100, -1, 1)).toThrow();
  });
});

describe('completed months in IST (Q3a)', () => {
  // 1 Oct 2026, 00:10 IST is still 30 Sep in UTC.
  const justAfterMidnightIst = Date.UTC(2026, 8, 30, 18, 40);
  // 30 Sep 2026, 23:50 IST.
  const justBeforeMidnightIst = Date.UTC(2026, 8, 30, 18, 20);

  it('the month just ended counts as completed only once IST has moved on', () => {
    expect(completedMonths(justAfterMidnightIst, 3)).toEqual(['2026-09', '2026-08', '2026-07']);
    expect(completedMonths(justBeforeMidnightIst, 3)).toEqual(['2026-08', '2026-07', '2026-06']);
    expect(isCompletedMonth('2026-09', justAfterMidnightIst)).toBe(true);
    expect(isCompletedMonth('2026-09', justBeforeMidnightIst)).toBe(false);
  });

  it('across a year boundary, 12 months, newest first', () => {
    const jan = Date.UTC(2027, 0, 15);
    const months = completedMonths(jan, 12);
    expect(months[0]).toBe('2026-12');
    expect(months[11]).toBe('2026-01');
    expect(months).toHaveLength(12);
  });

  it('the current and future months are not completed; junk is not a month', () => {
    const now = Date.UTC(2026, 9, 15);
    expect(isCompletedMonth('2026-10', now)).toBe(false);
    expect(isCompletedMonth('2027-01', now)).toBe(false);
    expect(isCompletedMonth('2026-13', now)).toBe(false);
    expect(isCompletedMonth('Sept', now)).toBe(false);
  });

  it('labels', () => {
    expect(monthLabel('2026-09')).toBe('September 2026');
    expect(monthLabel('2027-01')).toBe('January 2027');
  });
});
