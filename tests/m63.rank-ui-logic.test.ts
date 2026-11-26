import { describe, it, expect } from 'vitest';
import {
  bulkBarText,
  bulkReason,
  bulkSummary,
  describeChangeLines,
  formatIst,
  formatIstDate,
  paiseToRupeeText,
  parseMembers,
  parseWholeRupees,
  rankProgress,
  relativeTime,
  rewardForMember,
  rewardShort,
  rewardStatusPill,
  stepLine,
} from '../lib/ranks/view';
import { describeStepChanges, type RankStep } from '../lib/ranks/config';
import { ranksReport, toRankRewardRow, type RankRewardRow } from '../lib/reports/ranks-metrics';
import { ReportDataError } from '../lib/reports/metrics';

/** M6.3 D4 — the rank pages' view logic and the Ranks report maths (UX §2.2–§2.4, §2.10, §7). Pure. */

const money = (amountPaise: number) => ({ type: 'wallet' as const, amountPaise });
const gift = (description: string) => ({ type: 'gift' as const, description });

describe('reward wording (UX §7)', () => {
  it('short, member and step lines', () => {
    expect(rewardShort(money(500000))).toBe('₹5,000');
    expect(rewardShort(gift('Cap and bag'))).toBe('Cap and bag');
    expect(rewardForMember(money(10000000))).toBe('₹1,00,000 to your wallet');
    expect(rewardForMember(gift('Smartwatch'))).toBe('Gift: Smartwatch');
    expect(stepLine({ minMembers: 25, reward: money(100000) })).toBe('25 members · ₹1,000');
    expect(stepLine({ minMembers: 1, reward: gift('Cap') })).toBe('1 member · Cap');
    expect(
      stepLine({
        minMembers: 5,
        minChains: 5,
        minSalesPaise: 10000000,
        reward: gift('Bike'),
      })
    ).toBe('5 members + 5 chains + ₹1,00,000 sales · Bike');
  });

  it('pool-style paise are shown exactly, never rounded', () => {
    expect(rewardShort(money(2708333))).toBe('₹27,083.33');
  });
});

describe('status pills', () => {
  it.each([
    ['pending', 'Waiting for approval', 'clock'],
    ['credited', 'Credited', 'check'],
    ['handed_over', 'Handed over', 'gift'],
    ['rejected', 'Not approved', 'cross'],
  ])('%s → %s', (status, label, icon) => {
    expect(rewardStatusPill(status)).toMatchObject({ label, icon });
  });
});

describe('rankProgress', () => {
  it('figures, the bar and the words', () => {
    expect(rankProgress(112, { name: 'Platinum', minMembers: 250 })).toEqual({
      value: 112,
      max: 250,
      figures: '112 / 250',
      toGoText: '138 more to reach Platinum',
      valueText: '112 of 250 members',
    });
  });
  it('no next step: no progress block', () => {
    expect(rankProgress(500, null)).toBeNull();
  });
  it('0 members: an empty bar towards the first step', () => {
    expect(rankProgress(0, { name: 'Bronze', minMembers: 25 })).toMatchObject({ value: 0, max: 25, toGoText: '25 more to reach Bronze' });
  });
  it('multi-criteria progress: combines members, chains, and sales', () => {
    const next = {
      name: 'Leader',
      minMembers: 5,
      minChains: 5,
      minSalesPaise: 10000000, // ₹1,00,000
    };
    const p = rankProgress(
      { activeMembers: 3, completedChainsCount: 2, chainSalesPaise: 5000000 },
      next
    );
    expect(p).not.toBeNull();
    expect(p?.figures).toBe('3 / 5 members · 2 / 5 chains · ₹50,000 / ₹1,00,000 sales');
    expect(p?.toGoText).toBe('2 more members and 3 more chains and ₹50,000 more sales to reach Leader');
    // Lowest ratio is chains: 2/5 = 40%
    expect(p?.value).toBe(40);
  });
});

describe('times', () => {
  const now = Date.UTC(2026, 9, 14, 6, 0);
  it('relative', () => {
    expect(relativeTime(null, now)).toBe('never');
    expect(relativeTime(new Date(now - 20_000).toISOString(), now)).toBe('just now');
    expect(relativeTime(new Date(now - 12 * 60_000).toISOString(), now)).toBe('12 min ago');
    expect(relativeTime(new Date(now - 2 * 3600_000).toISOString(), now)).toBe('2 h ago');
    expect(relativeTime(new Date(now - 26 * 3600_000).toISOString(), now)).toBe('1 day ago');
    expect(relativeTime(new Date(now - 3 * 86400_000).toISOString(), now)).toBe('3 days ago');
  });
  it('absolute, in IST', () => {
    expect(formatIst('2026-10-14T03:42:00.000Z')).toBe('14 Oct 2026, 09:12 IST');
    expect(formatIstDate('2026-10-02T20:00:00.000Z')).toBe('3 Oct 2026');
    expect(formatIst(null)).toBe('—');
  });
});

describe('describeChangeLines (the save dialog and the history)', () => {
  const B: RankStep = { id: 'b', name: 'Bronze', minMembers: 25, reward: money(100000) };
  const S: RankStep = { id: 's', name: 'Silver', minMembers: 60, reward: gift('Cap and bag') };
  const G: RankStep = { id: 'g', name: 'Gold', minMembers: 100, reward: money(500000) };

  it('added, changed and removed, in the UX wording', () => {
    const lines = describeChangeLines(
      describeStepChanges(
        [B, S, G],
        [{ ...S, name: 'Silver star', minMembers: 50 }, { ...G, reward: gift('Trip') }, { id: 'p', name: 'Platinum', minMembers: 250, reward: money(1000000) }]
      )
    );
    expect(lines).toEqual([
      'Added Platinum: 250 members, ₹10,000',
      'Renamed Silver → Silver star',
      'Changed Silver star: 60 members → 50 members',
      'Changed Gold: ₹5,000 → Gift: Trip',
      'Removed Bronze',
    ]);
  });
  it('nothing changed: no lines', () => {
    expect(describeChangeLines(describeStepChanges([B], [B]))).toEqual([]);
  });
});

describe('the bulk bar (UX §2.4.3)', () => {
  const rows = [
    { id: 'a', snapshot: { reward: money(500000) } },
    { id: 'b', snapshot: { reward: money(1000000) } },
    { id: 'c', snapshot: { reward: gift('Cap') } },
  ];
  it('totals only the selected rows', () => {
    const s = bulkSummary(rows, new Set(['a', 'b', 'c']));
    expect(s).toEqual({ count: 3, moneyCount: 2, moneyPaise: 1500000, giftCount: 1 });
    expect(bulkBarText(s)).toBe('3 selected · ₹15,000 for 2 money rewards · 1 gift');
    expect(bulkBarText(bulkSummary(rows, new Set(['a'])))).toBe('1 selected · ₹5,000 for 1 money reward');
    expect(bulkSummary(rows, new Set())).toEqual({ count: 0, moneyCount: 0, moneyPaise: 0, giftCount: 0 });
  });
  it('refusal reasons in plain words', () => {
    expect(bulkReason('MEMBER_SUSPENDED')).toBe('the member is suspended');
    expect(bulkReason('NOT_PENDING')).toBe('already handled by someone else');
    expect(bulkReason('FAILED')).toBe("couldn't be saved — try again");
  });
});

describe('the editor inputs', () => {
  it('whole rupees, with commas, no paise', () => {
    expect(parseWholeRupees('1,00,000')).toEqual({ ok: true, value: 10000000 });
    expect(parseWholeRupees(' 500 ')).toEqual({ ok: true, value: 50000 });
    expect(parseWholeRupees('10.50')).toEqual({ ok: false, error: 'Enter whole rupees, no paise.' });
    expect(parseWholeRupees('0')).toEqual({ ok: false, error: 'Enter an amount above ₹0.' });
    expect(parseWholeRupees('abc')).toEqual({ ok: false, error: 'Enter an amount above ₹0.' });
    expect(parseWholeRupees('')).toEqual({ ok: false, error: 'Enter an amount above ₹0.' });
  });
  it('members: whole, 1 or more', () => {
    expect(parseMembers('25')).toEqual({ ok: true, value: 25 });
    expect(parseMembers('1,000')).toEqual({ ok: true, value: 1000 });
    for (const bad of ['0', '-1', '2.5', 'x', '']) expect(parseMembers(bad).ok).toBe(false);
  });
  it('paise back to the input text', () => {
    expect(paiseToRupeeText(100000)).toBe('1000');
    expect(paiseToRupeeText(150)).toBe('');
  });
});

describe('the Ranks report (UX §2.10)', () => {
  const row = (stepId: string, name: string, status: RankRewardRow['status'], amountPaise: number | null): RankRewardRow => ({
    stepId,
    name,
    rewardType: amountPaise === null ? 'gift' : 'wallet',
    amountPaise,
    status,
  });

  it('counts the period, the decisions and what waits now, per rank in step order', () => {
    const report = ranksReport(
      [row('b', 'Bronze', 'pending', 100000), row('b', 'Bronze', 'credited', 100000), row('s', 'Silver', 'pending', null)],
      [row('b', 'Bronze', 'credited', 100000), row('s', 'Silver', 'handed_over', null), row('old', 'Starter', 'rejected', 5000)],
      [row('b', 'Bronze', 'pending', 100000), row('s', 'Silver', 'pending', null)],
      [
        { id: 'b', name: 'Bronze' },
        { id: 's', name: 'Silver' },
        { id: 'g', name: 'Gold' },
      ]
    );
    expect(report).toMatchObject({
      unlocked: 3,
      credited: { count: 1, amountPaise: 100000 },
      handedOver: 1,
      rejected: 1,
      waitingNow: { count: 2, amountPaise: 100000 },
    });
    expect(report.byRank).toEqual([
      { stepId: 'b', name: 'Bronze', unlocked: 2, creditedPaise: 100000, handedOver: 0, rejected: 0, waiting: 1 },
      { stepId: 's', name: 'Silver', unlocked: 1, creditedPaise: 0, handedOver: 1, rejected: 0, waiting: 1 },
      { stepId: 'g', name: 'Gold', unlocked: 0, creditedPaise: 0, handedOver: 0, rejected: 0, waiting: 0 },
      { stepId: 'old', name: 'Starter', unlocked: 0, creditedPaise: 0, handedOver: 0, rejected: 1, waiting: 0 },
    ]);
  });

  it('reads a stored reward, and refuses corrupt money (never a silent zero)', () => {
    expect(toRankRewardRow({ stepId: 'b', status: 'credited', snapshot: { name: 'Bronze', reward: money(100000) } })).toEqual(
      row('b', 'Bronze', 'credited', 100000)
    );
    expect(() => toRankRewardRow({ stepId: 'b', status: 'credited', snapshot: { name: 'B', reward: { type: 'wallet', amountPaise: 1.5 } } })).toThrow(
      ReportDataError
    );
    expect(() => toRankRewardRow({ stepId: 'b', status: 'lost', snapshot: { name: 'B', reward: gift('x') } })).toThrow(ReportDataError);
  });
});
