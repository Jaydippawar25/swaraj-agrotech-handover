import { describe, it, expect } from 'vitest';
import {
  canApproveYear,
  describePoolChange,
  describeYearlySettingsChange,
  fyOptionLabel,
  poolStatText,
  rangeText,
  yearApproveButtonText,
  yearConfirmBodyText,
  yearConfirmTitle,
  yearPreviewState,
  type StoredYear,
} from '../lib/admin-pool/view';
import { DEFAULT_BANDS } from '../lib/admin-pool/config';

/**
 * M6.3 D6 — the pool page's view logic (UX §2.6, §7). Pure.
 *
 * M6.4 E4 (pre-approved, plan §6.2): the monthly run's preview helpers are
 * removed (monthly runs are read-only); the yearly ones replace them (UX
 * §2.9), and `describePoolChange` gains the yearly settings' lines (UX §2.8),
 * its existing cases unchanged.
 */

const year = (over: Partial<StoredYear> = {}): StoredYear => ({
  fy: 'FY2025-26',
  status: 'draft',
  netProfitPaise: 123_456_700,
  version: 2,
  preview: { payTotalPaise: 10_493_817, recipients: [{}, {}, {}] },
  ...over,
});
const inputs = (over: Partial<{ fy: string; netProfit: string }> = {}) => ({ fy: 'FY2025-26', netProfit: '12,34,567', ...over });

describe('the yearly preview state (UX §2.9)', () => {
  it('fresh when the form matches the saved draft and a preview exists', () => {
    expect(yearPreviewState(year(), inputs())).toBe('fresh');
    expect(yearPreviewState(year(), inputs({ netProfit: '1234567' }))).toBe('fresh');
    expect(canApproveYear(year(), inputs())).toBe(true);
  });

  it('stale as soon as the profit or the year changes; Approve is disabled', () => {
    for (const changed of [inputs({ netProfit: '12,34,568' }), inputs({ fy: 'FY2024-25' }), inputs({ netProfit: '12,34,567.5' })]) {
      expect(yearPreviewState(year(), changed)).toBe('stale');
      expect(canApproveYear(year(), changed)).toBe(false);
    }
  });

  it('none with no draft, an approved or closed year, or a draft without a preview', () => {
    expect(yearPreviewState(null, inputs())).toBe('none');
    expect(yearPreviewState(year({ status: 'approved' }), inputs())).toBe('none');
    expect(yearPreviewState(year({ status: 'closed' }), inputs())).toBe('none');
    expect(yearPreviewState(year({ preview: null }), inputs())).toBe('none');
  });

  it('nobody to pay can never be approved', () => {
    expect(canApproveYear(year({ preview: { payTotalPaise: 0, recipients: [] } }), inputs())).toBe(false);
  });
});

describe('the yearly totals text (UX §2.9)', () => {
  it('the year option, the pool stat, the button and the confirmation', () => {
    expect(fyOptionLabel('FY2025-26')).toBe('FY 2025–26 (1 Apr 2025 – 31 Mar 2026)');
    expect(poolStatText(123_456_700, 1000, 12_345_670)).toBe('₹1,23,456.70 (10% of ₹12,34,567)');
    expect(yearApproveButtonText(10_493_817, 'FY2025-26')).toBe('Approve and pay ₹1,04,938.17 for FY 2025–26');
    expect(yearConfirmTitle('FY2025-26')).toBe('Pay the FY 2025–26 pool?');
    expect(yearConfirmBodyText(10_493_817, 10, 4, 1_851_853)).toBe(
      "₹1,04,938.17 will be paid to 10 Special admins in 4 bands. ₹18,518.53 stays with the company. Each wallet is credited at once, and this year is then locked: it can't be changed or paid again."
    );
    expect(yearConfirmBodyText(100, 1, 1, 0)).toContain('1 Special admin in 1 band.');
    expect(rangeText(600, 800)).toBe('6.00–8.00%');
  });
});

describe('the change history lines (UX §2.6.5)', () => {
  const base = { minBp: 600, maxBp: 800, minLifetimeSalesPaise: 10_000_000, manual: [] as Array<{ uid: string; action: string; reason: string }> };
  const names = { k: 'Kiran Das', v: 'Vikram Rao' };

  it('the range and the sales rule', () => {
    expect(describePoolChange(base, { ...base, maxBp: 750, minLifetimeSalesPaise: 15_000_000 }, names)).toEqual([
      'Range 6.00–8.00% → 6.00–7.50%',
      'Sales rule ₹1,00,000 → ₹1,50,000',
    ]);
    expect(describePoolChange(null, base, names)).toEqual(['Range set to 6.00–8.00%', 'Sales rule set to ₹1,00,000']);
  });

  it('who was added, kept out, or removed — with the reason', () => {
    const withK = { ...base, manual: [{ uid: 'k', action: 'include', reason: 'Founding partner' }] };
    const withKV = { ...withK, manual: [...withK.manual, { uid: 'v', action: 'exclude', reason: 'Leaving' }] };
    expect(describePoolChange(base, withK, names)).toEqual(['Added Kiran Das to the pool: "Founding partner"']);
    expect(describePoolChange(withK, withKV, names)).toEqual(['Kept Vikram Rao out of the pool: "Leaving"']);
    expect(describePoolChange(withKV, withK, names, 'Stayed after all')).toEqual(['Removed Vikram Rao from the list: "Stayed after all"']);
  });

  // M6.4 E4: the yearly settings (UX §2.8).
  const yearly = { poolBp: 1000, minChainSalesPaise: 100, bands: DEFAULT_BANDS.map((b) => ({ ...b })), manual: [] as Array<{ uid: string; action: string; reason: string }> };

  it('the pool, the threshold and each band', () => {
    const bands = yearly.bands.map((b) => ({ ...b }));
    bands[1] = { ...bands[1], name: 'Silver', minChainSalesPaise: 1_200_100 };
    bands[2] = { ...bands[2], allocationBp: 2500 };
    bands[4] = { ...bands[4], allocationBp: 1500 };
    expect(describePoolChange(yearly, { ...yearly, poolBp: 1200, minChainSalesPaise: 10_000, bands }, names)).toEqual([
      'Pool 10% → 12%',
      'Threshold ₹1 → ₹100',
      'Renamed Rank 2 → Silver',
      'Silver minimum ₹10,001 → ₹12,001',
      'Rank 3 share 20% → 25%',
      'Rank 5 share 20% → 15%',
    ]);
    expect(describeYearlySettingsChange(yearly, yearly)).toEqual([]);
  });

  it('the M6.4 migration entry: the monthly fields out, the yearly ones set', () => {
    expect(describePoolChange(base, yearly, names)).toEqual([
      'Pool set to 10%',
      'Threshold set to ₹1',
      'Bands set to Rank 1 from ₹1 (20%), Rank 2 from ₹10,001 (20%), Rank 3 from ₹25,001 (20%), Rank 4 from ₹50,001 (20%), Rank 5 from ₹75,001 (20%)',
    ]);
  });

  it('a hand-list change under the yearly settings names only the person', () => {
    const withK = { ...yearly, manual: [{ uid: 'k', action: 'include', reason: 'Founding partner' }] };
    expect(describePoolChange(yearly, withK, names)).toEqual(['Added Kiran Das to the pool: "Founding partner"']);
  });
});
